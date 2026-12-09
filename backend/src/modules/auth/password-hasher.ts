import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const argon2Async = promisify(argon2);

export interface Argon2Params {
  /** Memory cost in KiB. */
  memory: number;
  /** Number of passes (time cost). */
  passes: number;
  parallelism: number;
}

/** OWASP Password Storage Cheat Sheet minimum for argon2id: m=19 MiB, t=2, p=1. */
export const DEFAULT_ARGON2_PARAMS: Argon2Params = { memory: 19_456, passes: 2, parallelism: 1 };

const SALT_BYTES = 16;
const TAG_BYTES = 32;
const PHC_PATTERN =
  /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

const toB64 = (buffer: Buffer) => buffer.toString('base64').replace(/=+$/, '');
const fromB64 = (value: string) => Buffer.from(value, 'base64');

/**
 * argon2id password hashing (Node's built-in implementation), stored as a standard PHC
 * string so parameters can be raised later: hashes with outdated parameters are
 * transparently upgraded at the next successful login (`needsRehash`).
 */
export class PasswordHasher {
  private dummyHash: Promise<string> | null = null;

  constructor(private readonly params: Argon2Params = DEFAULT_ARGON2_PARAMS) {}

  async hash(password: string): Promise<string> {
    const salt = randomBytes(SALT_BYTES);
    const tag = await this.derive(password, salt, this.params, TAG_BYTES);
    const { memory, passes, parallelism } = this.params;

    return `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${toB64(salt)}$${toB64(tag)}`;
  }

  async verify(storedHash: string, password: string): Promise<boolean> {
    const parsed = PHC_PATTERN.exec(storedHash);

    if (!parsed) {
      return false;
    }

    const [, memory, passes, parallelism, salt, expected] = parsed;
    const expectedTag = fromB64(expected as string);
    const actualTag = await this.derive(
      password,
      fromB64(salt as string),
      { memory: Number(memory), passes: Number(passes), parallelism: Number(parallelism) },
      expectedTag.length,
    );

    // Constant-time comparison: no early exit that leaks how many bytes matched.
    return actualTag.length === expectedTag.length && timingSafeEqual(actualTag, expectedTag);
  }

  needsRehash(storedHash: string): boolean {
    const parsed = PHC_PATTERN.exec(storedHash);

    if (!parsed) return true;

    const [, memory, passes, parallelism] = parsed;

    return (
      Number(memory) < this.params.memory ||
      Number(passes) < this.params.passes ||
      Number(parallelism) !== this.params.parallelism
    );
  }

  /**
   * A valid hash of a random password. Verifying against it when the email is unknown makes
   * "no such user" take as long as "wrong password", closing a user-enumeration timing leak.
   */
  getDummyHash(): Promise<string> {
    this.dummyHash ??= this.hash(randomBytes(32).toString('hex'));
    return this.dummyHash;
  }

  private derive(
    password: string,
    salt: Buffer,
    params: Argon2Params,
    tagLength: number,
  ): Promise<Buffer> {
    return argon2Async('argon2id', {
      message: Buffer.from(password.normalize('NFKC'), 'utf8'),
      nonce: salt,
      memory: params.memory,
      passes: params.passes,
      parallelism: params.parallelism,
      tagLength,
    });
  }
}

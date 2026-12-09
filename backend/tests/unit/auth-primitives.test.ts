import { describe, expect, it } from 'vitest';

import { describeUserAgent } from '../../src/modules/auth/auth.presenter.js';
import { PasswordHasher } from '../../src/modules/auth/password-hasher.js';
import { checkPassword } from '../../src/modules/auth/password-policy.js';
import { RefreshTokens, TokenService } from '../../src/modules/auth/token-service.js';

const hasher = new PasswordHasher({ memory: 256, passes: 1, parallelism: 1 });

describe('PasswordHasher (argon2id)', () => {
  it('produces salted PHC strings that verify only the right password', async () => {
    const first = await hasher.hash('correct horse battery');
    const second = await hasher.hash('correct horse battery');

    expect(first).toMatch(/^\$argon2id\$v=19\$m=256,t=1,p=1\$/);
    expect(first).not.toBe(second); // random salt
    expect(await hasher.verify(first, 'correct horse battery')).toBe(true);
    expect(await hasher.verify(first, 'correct horse batterY')).toBe(false);
  });

  it('normalises Unicode so visually identical passwords match', async () => {
    const hash = await hasher.hash('café-passphrase'); // precomposed é

    expect(await hasher.verify(hash, 'café-passphrase')).toBe(true); // e + combining accent
  });

  it('rejects malformed stored hashes instead of throwing', async () => {
    expect(await hasher.verify('plaintext-password', 'plaintext-password')).toBe(false);
    expect(await hasher.verify('$argon2id$v=19$m=1,t=1,p=1$$', 'x')).toBe(false);
  });

  it('flags hashes made with weaker parameters for upgrade', async () => {
    const strong = new PasswordHasher({ memory: 512, passes: 2, parallelism: 1 });

    expect(strong.needsRehash(await hasher.hash('a long passphrase'))).toBe(true);
    expect(strong.needsRehash(await strong.hash('a long passphrase'))).toBe(false);
  });
});

describe('password policy', () => {
  it.each([
    ['short', /at least 10/],
    ['x'.repeat(129), /at most 128/],
    ['password123', /too common/],
    ['zzzzzzzzzzzz', /too common/],
    ['jane.doe-secret', /email/],
  ])('rejects %j', (password, message) => {
    expect(checkPassword(password, { email: 'jane.doe@example.com' })).toMatch(message);
  });

  it('accepts long passphrases without composition rules', () => {
    expect(checkPassword('purple elephants dance quietly')).toBeNull();
  });
});

describe('TokenService', () => {
  const tokens = new TokenService({
    secret: new TextEncoder().encode('a'.repeat(48)),
    issuer: 'verbatim',
    accessTokenTtlSeconds: 900,
    mediaTokenTtlSeconds: 3600,
  });

  it('round-trips access tokens', async () => {
    const { token, expiresAt } = await tokens.signAccessToken({
      userId: 'u1',
      sessionId: 's1',
      role: 'user',
    });

    expect(await tokens.verifyAccessToken(token)).toEqual({
      userId: 'u1',
      sessionId: 's1',
      role: 'user',
    });
    expect(new Date(expiresAt).getTime() - Date.now()).toBeGreaterThan(890_000);
  });

  it('returns the same media URL token within a time bucket (stable <video src>)', async () => {
    const claims = { userId: 'u1', sessionId: 's1', mediaId: 'm1' };
    const first = await tokens.signMediaToken(claims);
    const second = await tokens.signMediaToken(claims);

    expect(second.token).toBe(first.token);
    expect(new Date(first.expiresAt).getTime() - Date.now()).toBeGreaterThan(3_600_000 - 5_000);
  });

  it('binds media tokens to a single media id and keeps the audiences separate', async () => {
    const media = await tokens.signMediaToken({ userId: 'u1', sessionId: 's1', mediaId: 'm1' });
    const access = await tokens.signAccessToken({ userId: 'u1', sessionId: 's1', role: 'user' });

    await expect(tokens.verifyMediaToken(media.token, 'm1')).resolves.toMatchObject({
      mediaId: 'm1',
    });
    await expect(tokens.verifyMediaToken(media.token, 'm2')).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
    });
    await expect(tokens.verifyAccessToken(media.token)).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
    });
    await expect(tokens.verifyMediaToken(access.token, 'm1')).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
    });
  });
});

describe('refresh tokens', () => {
  it('are 256-bit random values stored as deterministic SHA-256 hashes', () => {
    const token = RefreshTokens.generate();

    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(RefreshTokens.generate()).not.toBe(token);
    expect(RefreshTokens.hash(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(RefreshTokens.hash(token)).toBe(RefreshTokens.hash(token));
  });
});

describe('describeUserAgent', () => {
  it.each([
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
      'Chrome on Windows',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15',
      'Safari on macOS',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0',
      'Edge on Windows',
    ],
    [null, 'Unknown device'],
  ])('%s → %s', (userAgent, expected) => {
    expect(describeUserAgent(userAgent)).toBe(expected);
  });
});

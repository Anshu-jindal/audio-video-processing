import type { Database } from '../../db/database.js';
import { AppError } from '../../shared/errors/app-error.js';
import { ErrorCode } from '../../shared/errors/error-codes.js';

export interface LoginThrottleConfig {
  maxFailures: number;
  lockoutMs: number;
}

interface AttemptRow {
  failures: number;
  first_failed_at: string;
  locked_until: string | null;
}

/**
 * Per-account brute-force protection, persisted so it survives restarts and is shared by
 * every API process. Keyed by the normalised email — including emails with no account —
 * so a lockout never confirms that an account exists.
 *
 * Complements the per-IP rate limiter: the limiter slows one attacker hitting many accounts,
 * the throttle stops many IPs (a botnet) hammering one account.
 */
export class LoginThrottle {
  constructor(
    private readonly db: Database,
    private readonly config: LoginThrottleConfig,
  ) {}

  /** Throws ACCOUNT_LOCKED (429 + retry hint) while the identifier is locked out. */
  assertNotLocked(identifier: string): void {
    const row = this.find(identifier);

    if (!row?.locked_until) return;

    const remainingMs = new Date(row.locked_until).getTime() - Date.now();

    if (remainingMs > 0) {
      throw new AppError(
        ErrorCode.ACCOUNT_LOCKED,
        'Too many failed sign-in attempts. Try again later',
        {
          status: 429,
          details: { retryAfterSeconds: Math.ceil(remainingMs / 1000) },
        },
      );
    }
  }

  recordFailure(identifier: string): void {
    const now = Date.now();
    const row = this.find(identifier);
    const windowExpired =
      !row || now - new Date(row.first_failed_at).getTime() > this.config.lockoutMs;

    const failures = windowExpired ? 1 : row.failures + 1;
    const firstFailedAt = windowExpired ? new Date(now).toISOString() : row.first_failed_at;
    const lockedUntil =
      failures >= this.config.maxFailures
        ? new Date(now + this.config.lockoutMs).toISOString()
        : null;

    this.db
      .prepare(
        `INSERT INTO login_attempts (identifier, failures, first_failed_at, locked_until)
         VALUES (@identifier, @failures, @firstFailedAt, @lockedUntil)
         ON CONFLICT (identifier) DO UPDATE SET
           failures = excluded.failures,
           first_failed_at = excluded.first_failed_at,
           locked_until = excluded.locked_until`,
      )
      .run({ identifier, failures, firstFailedAt, lockedUntil });
  }

  reset(identifier: string): void {
    this.db.prepare('DELETE FROM login_attempts WHERE identifier = ?').run(identifier);
  }

  /** Housekeeping: forget attempts whose window and lock have both lapsed. */
  purgeExpired(): number {
    const cutoff = new Date(Date.now() - this.config.lockoutMs).toISOString();

    return this.db
      .prepare(
        `DELETE FROM login_attempts
         WHERE first_failed_at < @cutoff AND (locked_until IS NULL OR locked_until < @now)`,
      )
      .run({ cutoff, now: new Date().toISOString() }).changes;
  }

  private find(identifier: string): AttemptRow | undefined {
    return this.db
      .prepare<[string], AttemptRow>(
        'SELECT failures, first_failed_at, locked_until FROM login_attempts WHERE identifier = ?',
      )
      .get(identifier);
  }
}

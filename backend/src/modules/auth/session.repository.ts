import type { Database } from '../../db/database.js';
import { nowIso } from '../../shared/utils/time.js';
import type { AuthSession, ClientInfo, User } from './auth.types.js';
import { toUser, type UserRow } from './user.row.js';

interface SessionRow {
  id: string;
  user_id: string;
  user_agent: string | null;
  ip_address: string | null;
  created_at: string;
  last_used_at: string;
  idle_expires_at: string;
  absolute_expires_at: string;
  revoked_at: string | null;
  revoked_reason: string | null;
}

const toSession = (row: SessionRow): AuthSession => ({
  id: row.id,
  userId: row.user_id,
  userAgent: row.user_agent,
  ipAddress: row.ip_address,
  createdAt: row.created_at,
  lastUsedAt: row.last_used_at,
  idleExpiresAt: row.idle_expires_at,
  absoluteExpiresAt: row.absolute_expires_at,
  revokedAt: row.revoked_at,
  revokedReason: row.revoked_reason,
});

export interface RefreshTokenRecord {
  tokenHash: string;
  expiresAt: string;
  rotatedAt: string | null;
  session: AuthSession;
}

export interface NewSession extends ClientInfo {
  id: string;
  userId: string;
  idleExpiresAt: string;
  absoluteExpiresAt: string;
}

/** SQL fragment: session is usable right now. */
const ACTIVE_SESSION = `s.revoked_at IS NULL AND s.idle_expires_at > @now AND s.absolute_expires_at > @now`;

export class SessionRepository {
  constructor(private readonly db: Database) {}

  create(session: NewSession, refreshTokenHash: string): AuthSession {
    const now = nowIso();

    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO auth_sessions
             (id, user_id, user_agent, ip_address, created_at, last_used_at, idle_expires_at, absolute_expires_at)
           VALUES (@id, @userId, @userAgent, @ipAddress, @now, @now, @idleExpiresAt, @absoluteExpiresAt)`,
        )
        .run({ ...session, now });

      this.insertRefreshToken(refreshTokenHash, session.id, session.idleExpiresAt, now);
    })();

    return this.findById(session.id) as AuthSession;
  }

  findById(id: string): AuthSession | null {
    const row = this.db
      .prepare<[string], SessionRow>('SELECT * FROM auth_sessions WHERE id = ?')
      .get(id);
    return row ? toSession(row) : null;
  }

  findRefreshToken(tokenHash: string): RefreshTokenRecord | null {
    const row = this.db
      .prepare<
        [string],
        SessionRow & { token_hash: string; token_expires_at: string; rotated_at: string | null }
      >(
        `SELECT s.*, t.token_hash, t.expires_at AS token_expires_at, t.rotated_at
         FROM refresh_tokens t
         JOIN auth_sessions s ON s.id = t.session_id
         WHERE t.token_hash = ?`,
      )
      .get(tokenHash);

    return row
      ? {
          tokenHash: row.token_hash,
          expiresAt: row.token_expires_at,
          rotatedAt: row.rotated_at,
          session: toSession(row),
        }
      : null;
  }

  /**
   * Rotate atomically: the presented token is marked used and a new one issued in the same
   * transaction. The `rotated_at IS NULL` guard means two concurrent refreshes with the same
   * token can't both succeed.
   */
  rotate(
    oldHash: string,
    newHash: string,
    sessionId: string,
    idleExpiresAt: string,
    client: ClientInfo,
  ): boolean {
    const now = nowIso();

    return this.db.transaction(() => {
      const marked = this.db
        .prepare(
          'UPDATE refresh_tokens SET rotated_at = ? WHERE token_hash = ? AND rotated_at IS NULL',
        )
        .run(now, oldHash).changes;

      if (marked === 0) return false;

      this.insertRefreshToken(newHash, sessionId, idleExpiresAt, now);

      this.db
        .prepare(
          `UPDATE auth_sessions
           SET last_used_at = @now, idle_expires_at = @idleExpiresAt,
               user_agent = COALESCE(@userAgent, user_agent), ip_address = COALESCE(@ipAddress, ip_address)
           WHERE id = @sessionId`,
        )
        .run({ now, idleExpiresAt, sessionId, ...client });

      return true;
    })();
  }

  /** Session + user for request authentication, only if the session is live and the user active. */
  findActiveWithUser(sessionId: string): { session: AuthSession; user: User } | null {
    const session = this.db
      .prepare<{ id: string; now: string }, SessionRow>(
        `SELECT s.* FROM auth_sessions s WHERE s.id = @id AND ${ACTIVE_SESSION}`,
      )
      .get({ id: sessionId, now: nowIso() });

    if (!session) return null;

    const user = this.db
      .prepare<[string], UserRow>(`SELECT * FROM users WHERE id = ? AND status = 'active'`)
      .get(session.user_id);

    return user ? { session: toSession(session), user: toUser(user) } : null;
  }

  listActiveForUser(userId: string): AuthSession[] {
    return this.db
      .prepare<{ userId: string; now: string }, SessionRow>(
        `SELECT s.* FROM auth_sessions s
         WHERE s.user_id = @userId AND ${ACTIVE_SESSION}
         ORDER BY s.last_used_at DESC`,
      )
      .all({ userId, now: nowIso() })
      .map(toSession);
  }

  revoke(sessionId: string, reason: string): boolean {
    return (
      this.db
        .prepare(
          'UPDATE auth_sessions SET revoked_at = ?, revoked_reason = ? WHERE id = ? AND revoked_at IS NULL',
        )
        .run(nowIso(), reason, sessionId).changes > 0
    );
  }

  revokeAllForUser(userId: string, reason: string, exceptSessionId: string | null = null): number {
    return this.db
      .prepare(
        `UPDATE auth_sessions SET revoked_at = @now, revoked_reason = @reason
         WHERE user_id = @userId AND revoked_at IS NULL AND (@except IS NULL OR id != @except)`,
      )
      .run({ now: nowIso(), reason, userId, except: exceptSessionId }).changes;
  }

  /** Housekeeping: expired sessions go immediately; revoked ones are kept 30 days for auditing. */
  purgeExpired(): number {
    const now = nowIso();
    const auditCutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

    return this.db
      .prepare(
        `DELETE FROM auth_sessions
         WHERE (revoked_at IS NULL AND (idle_expires_at <= @now OR absolute_expires_at <= @now))
            OR (revoked_at IS NOT NULL AND revoked_at <= @auditCutoff)`,
      )
      .run({ now, auditCutoff }).changes;
  }

  private insertRefreshToken(
    tokenHash: string,
    sessionId: string,
    expiresAt: string,
    now: string,
  ): void {
    this.db
      .prepare(
        'INSERT INTO refresh_tokens (token_hash, session_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
      )
      .run(tokenHash, sessionId, now, expiresAt);
  }
}

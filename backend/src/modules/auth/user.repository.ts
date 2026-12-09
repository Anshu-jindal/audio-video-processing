import type { Database } from '../../db/database.js';
import { nowIso } from '../../shared/utils/time.js';
import type { Role, User, UserStatus } from './auth.types.js';
import { toUser, type UserRow } from './user.row.js';

export interface NewUser {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: Role;
}

export interface UserWithStats extends User {
  mediaCount: number;
  activeSessionCount: number;
}

export class UserRepository {
  constructor(private readonly db: Database) {}

  count(): number {
    return (
      this.db.prepare<[], { total: number }>('SELECT COUNT(*) AS total FROM users').get()?.total ??
      0
    );
  }

  insert(user: NewUser): User {
    const timestamp = nowIso();

    this.db
      .prepare(
        `INSERT INTO users (id, email, name, password_hash, role, password_changed_at, created_at, updated_at)
         VALUES (@id, @email, @name, @passwordHash, @role, @timestamp, @timestamp, @timestamp)`,
      )
      .run({ ...user, timestamp });

    return this.findById(user.id) as User;
  }

  findById(id: string): User | null {
    const row = this.db.prepare<[string], UserRow>('SELECT * FROM users WHERE id = ?').get(id);
    return row ? toUser(row) : null;
  }

  /** Case-insensitive thanks to `COLLATE NOCASE` on the column. */
  findByEmail(email: string): User | null {
    const row = this.db
      .prepare<[string], UserRow>('SELECT * FROM users WHERE email = ?')
      .get(email);
    return row ? toUser(row) : null;
  }

  findByIds(ids: string[]): Map<string, User> {
    if (ids.length === 0) return new Map();

    const placeholders = ids.map(() => '?').join(', ');
    const rows = this.db
      .prepare<string[], UserRow>(`SELECT * FROM users WHERE id IN (${placeholders})`)
      .all(...ids);

    return new Map(rows.map((row) => [row.id, toUser(row)]));
  }

  listWithStats(): UserWithStats[] {
    return this.db
      .prepare<[string], UserRow & { media_count: number; active_session_count: number }>(
        `SELECT u.*,
           (SELECT COUNT(*) FROM media_files m WHERE m.owner_id = u.id) AS media_count,
           (SELECT COUNT(*) FROM auth_sessions s
             WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.idle_expires_at > ?) AS active_session_count
         FROM users u
         ORDER BY u.created_at ASC`,
      )
      .all(nowIso())
      .map((row) => ({
        ...toUser(row),
        mediaCount: row.media_count,
        activeSessionCount: row.active_session_count,
      }));
  }

  countActiveAdmins(): number {
    return (
      this.db
        .prepare<[], { total: number }>(
          `SELECT COUNT(*) AS total FROM users WHERE role = 'admin' AND status = 'active'`,
        )
        .get()?.total ?? 0
    );
  }

  updateProfile(id: string, name: string): void {
    this.db
      .prepare('UPDATE users SET name = ?, updated_at = ? WHERE id = ?')
      .run(name, nowIso(), id);
  }

  updatePassword(id: string, passwordHash: string, { rotated }: { rotated: boolean }): void {
    const now = nowIso();

    // A transparent rehash (parameter upgrade) is not a password change for session purposes.
    this.db
      .prepare(
        `UPDATE users
         SET password_hash = @passwordHash,
             password_changed_at = CASE WHEN @rotated THEN @now ELSE password_changed_at END,
             updated_at = @now
         WHERE id = @id`,
      )
      .run({ id, passwordHash, now, rotated: rotated ? 1 : 0 });
  }

  updateRole(id: string, role: Role): void {
    this.db
      .prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?')
      .run(role, nowIso(), id);
  }

  updateStatus(id: string, status: UserStatus): void {
    this.db
      .prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, nowIso(), id);
  }

  recordLogin(id: string): void {
    this.db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso(), id);
  }

  /** Give media created before authentication existed to the first administrator. */
  adoptOrphanMedia(ownerId: string): number {
    return this.db
      .prepare('UPDATE media_files SET owner_id = ? WHERE owner_id IS NULL')
      .run(ownerId).changes;
  }
}

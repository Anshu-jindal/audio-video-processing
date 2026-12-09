import type { Database } from '../../db/database.js';
import { AppError } from '../../shared/errors/app-error.js';
import type { Logger } from '../../shared/logger.js';
import type { AuthContext, Role, UserStatus } from '../auth/auth.types.js';
import type { SessionRepository } from '../auth/session.repository.js';
import type { UserRepository, UserWithStats } from '../auth/user.repository.js';
import type { AppSettings, SettingsRepository } from '../settings/settings.repository.js';

export interface UserUpdate {
  role?: Role;
  status?: UserStatus;
}

export class AdminService {
  constructor(
    private readonly db: Database,
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly settings: SettingsRepository,
    private readonly logger: Logger,
  ) {}

  listUsers(): UserWithStats[] {
    return this.users.listWithStats();
  }

  /**
   * Change a user's role or status. Guards:
   *  • admins can't change themselves (no accidental self-lockout), and
   *  • the last active admin can't be demoted or disabled.
   * Disabling revokes every session at once; role changes apply on the next request because
   * the role is read from the database, not trusted from the token.
   */
  updateUser(actor: AuthContext, userId: string, update: UserUpdate): UserWithStats {
    if (actor.userId === userId) {
      throw AppError.forbidden('You cannot change your own role or status');
    }

    this.db
      .transaction(() => {
        const target = this.users.findById(userId);

        if (!target) throw AppError.notFound('User', userId);

        const losesAdmin =
          target.role === 'admin' &&
          target.status === 'active' &&
          (update.role === 'user' || update.status === 'disabled');

        if (losesAdmin && this.users.countActiveAdmins() <= 1) {
          throw AppError.conflict('At least one active administrator is required');
        }

        if (update.role && update.role !== target.role) this.users.updateRole(userId, update.role);

        if (update.status && update.status !== target.status) {
          this.users.updateStatus(userId, update.status);
          if (update.status === 'disabled')
            this.sessions.revokeAllForUser(userId, 'account_disabled');
        }
      })
      .immediate();

    this.logger.info({ actorId: actor.userId, userId, update }, 'User updated by admin');

    return this.findWithStats(userId);
  }

  revokeUserSessions(actor: AuthContext, userId: string): number {
    if (!this.users.findById(userId)) throw AppError.notFound('User', userId);

    const revoked = this.sessions.revokeAllForUser(
      userId,
      'revoked_by_admin',
      actor.userId === userId ? actor.sessionId : null,
    );

    this.logger.info({ actorId: actor.userId, userId, revoked }, 'Sessions revoked by admin');

    return revoked;
  }

  getSettings(): AppSettings {
    return this.settings.get();
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    return this.settings.update(patch);
  }

  private findWithStats(userId: string): UserWithStats {
    const user = this.users.listWithStats().find((candidate) => candidate.id === userId);

    if (!user) throw AppError.notFound('User', userId);

    return user;
  }
}

import { randomUUID } from 'node:crypto';

import type { Database } from '../../db/database.js';
import { AppError } from '../../shared/errors/app-error.js';
import { ErrorCode } from '../../shared/errors/error-codes.js';
import type { Logger } from '../../shared/logger.js';
import type { SettingsRepository } from '../settings/settings.repository.js';
import type {
  AuthContext,
  AuthSession,
  ClientInfo,
  IssuedSession,
  Role,
  User,
} from './auth.types.js';
import type { LoginThrottle } from './login-throttle.js';
import type { PasswordHasher } from './password-hasher.js';
import { checkPassword } from './password-policy.js';
import type { SessionRepository } from './session.repository.js';
import { RefreshTokens, type SignedToken, type TokenService } from './token-service.js';
import type { UserRepository } from './user.repository.js';

export interface AuthServiceSettings {
  refreshIdleTtlMs: number;
  refreshAbsoluteTtlMs: number;
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
}

/**
 * Two concurrent refreshes with the same cookie (e.g. two tabs waking up together) are a
 * benign race, not theft. Within this window the loser gets a retryable conflict instead
 * of having the whole session revoked.
 */
const REFRESH_RACE_GRACE_MS = 10_000;

export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

export class AuthService {
  constructor(
    private readonly db: Database,
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly settingsRepository: SettingsRepository,
    private readonly hasher: PasswordHasher,
    private readonly tokens: TokenService,
    private readonly throttle: LoginThrottle,
    private readonly settings: AuthServiceSettings,
    private readonly logger: Logger,
  ) {}

  // ─── Registration & login ──────────────────────────────────────────────

  /**
   * Open sign-up. The very first account becomes the administrator (and adopts any media
   * uploaded before authentication existed); later accounts are regular users. Sign-up can
   * be disabled by an admin, except while no account exists (bootstrap).
   */
  async register(input: RegisterInput, client: ClientInfo): Promise<IssuedSession> {
    const email = normalizeEmail(input.email);
    const name = input.name.trim();

    if (this.users.count() > 0 && !this.settingsRepository.get().signupEnabled) {
      throw new AppError(ErrorCode.SIGNUP_DISABLED, 'Sign-up is currently disabled', {
        status: 403,
      });
    }

    this.assertPasswordAcceptable(input.password, { email, name });

    const passwordHash = await this.hasher.hash(input.password);

    // IMMEDIATE transaction: "count users, then insert" can't race into two admins.
    const user = this.db
      .transaction(() => {
        if (this.users.findByEmail(email)) {
          throw new AppError(ErrorCode.EMAIL_TAKEN, 'An account with this email already exists', {
            status: 409,
          });
        }

        const role: Role = this.users.count() === 0 ? 'admin' : 'user';
        const created = this.users.insert({ id: randomUUID(), email, name, passwordHash, role });

        if (role === 'admin') {
          const adopted = this.users.adoptOrphanMedia(created.id);
          if (adopted > 0) this.logger.info({ adopted }, 'First admin adopted pre-existing media');
        }

        return created;
      })
      .immediate();

    this.logger.info({ userId: user.id, role: user.role }, 'User registered');

    return this.startSession(user, client);
  }

  async login(emailInput: string, password: string, client: ClientInfo): Promise<IssuedSession> {
    const email = normalizeEmail(emailInput);
    this.throttle.assertNotLocked(email);

    const user = this.users.findByEmail(email);
    // Always run a full argon2 verification so unknown emails take as long as wrong passwords.
    const valid = await this.hasher.verify(
      user?.passwordHash ?? (await this.hasher.getDummyHash()),
      password,
    );

    if (!user || !valid) {
      this.throttle.recordFailure(email);
      this.logger.warn({ email: maskEmail(email), ip: client.ipAddress }, 'Failed sign-in attempt');

      throw new AppError(ErrorCode.INVALID_CREDENTIALS, 'Invalid email or password', {
        status: 401,
      });
    }

    // Revealed only after a correct password, so it can't be used to probe for accounts.
    if (user.status !== 'active') {
      throw new AppError(ErrorCode.ACCOUNT_DISABLED, 'This account has been disabled', {
        status: 403,
      });
    }

    this.throttle.reset(email);

    if (this.hasher.needsRehash(user.passwordHash)) {
      this.users.updatePassword(user.id, await this.hasher.hash(password), { rotated: false });
    }

    return this.startSession(user, client);
  }

  // ─── Token refresh & logout ────────────────────────────────────────────

  /**
   * Refresh-token rotation with reuse detection: every refresh consumes the presented token
   * and issues a new one. Presenting a token that was already consumed means it was copied
   * (stolen), so the entire session is revoked — both the thief's and the victim's copies die.
   */
  async refresh(refreshToken: string | undefined, client: ClientInfo): Promise<IssuedSession> {
    if (!refreshToken) {
      throw AppError.unauthenticated(ErrorCode.UNAUTHENTICATED, 'No active session');
    }

    const presentedHash = RefreshTokens.hash(refreshToken);
    const record = this.sessions.findRefreshToken(presentedHash);

    if (!record) {
      throw AppError.unauthenticated(ErrorCode.INVALID_TOKEN, 'Invalid session');
    }

    const { session } = record;

    if (record.rotatedAt) {
      const sinceRotationMs = Date.now() - new Date(record.rotatedAt).getTime();

      if (sinceRotationMs <= REFRESH_RACE_GRACE_MS && !session.revokedAt) {
        throw new AppError(ErrorCode.CONFLICT, 'Session was refreshed concurrently; retry', {
          status: 409,
          details: { retry: true },
        });
      }

      this.sessions.revoke(session.id, 'refresh_token_reuse');
      this.logger.warn(
        { sessionId: session.id, userId: session.userId, ip: client.ipAddress },
        'Refresh token reuse detected; session revoked',
      );

      throw AppError.unauthenticated(ErrorCode.SESSION_REVOKED, 'Session has been revoked');
    }

    this.assertSessionUsable(session, record.expiresAt);

    const user = this.users.findById(session.userId);

    if (!user || user.status !== 'active') {
      this.sessions.revoke(session.id, 'user_inactive');
      throw AppError.unauthenticated(ErrorCode.SESSION_REVOKED, 'Session has been revoked');
    }

    const nextToken = RefreshTokens.generate();
    const idleExpiresAt = this.nextIdleExpiry(session.absoluteExpiresAt);

    if (
      !this.sessions.rotate(
        presentedHash,
        RefreshTokens.hash(nextToken),
        session.id,
        idleExpiresAt,
        client,
      )
    ) {
      // Lost a race with a concurrent refresh between our read and the guarded update.
      throw new AppError(ErrorCode.CONFLICT, 'Session was refreshed concurrently; retry', {
        status: 409,
        details: { retry: true },
      });
    }

    const access = await this.signAccess(user, session.id);

    return {
      user,
      accessToken: access.token,
      accessTokenExpiresAt: access.expiresAt,
      refreshToken: nextToken,
      refreshTokenExpiresAt: idleExpiresAt,
    };
  }

  /** Revoke the session identified by the refresh cookie and/or the access token. Idempotent. */
  logout(refreshToken: string | undefined, auth: AuthContext | undefined): void {
    const sessionId =
      auth?.sessionId ??
      (refreshToken
        ? this.sessions.findRefreshToken(RefreshTokens.hash(refreshToken))?.session.id
        : undefined);

    if (sessionId) {
      this.sessions.revoke(sessionId, 'logout');
    }
  }

  // ─── Request authentication ────────────────────────────────────────────

  /**
   * Verify a Bearer access token *and* that its session is still live. The extra indexed
   * lookup is what makes logout, "sign out other devices" and account disabling effective
   * immediately instead of when the JWT happens to expire.
   */
  async authenticate(accessToken: string): Promise<AuthContext> {
    const claims = await this.tokens.verifyAccessToken(accessToken);
    return this.resolveSession(claims.sessionId, claims.userId);
  }

  async issueMediaToken(auth: AuthContext, mediaId: string): Promise<SignedToken> {
    return this.tokens.signMediaToken({ userId: auth.userId, sessionId: auth.sessionId, mediaId });
  }

  async authenticateMediaToken(token: string, mediaId: string): Promise<AuthContext> {
    const claims = await this.tokens.verifyMediaToken(token, mediaId);
    return this.resolveSession(claims.sessionId, claims.userId);
  }

  // ─── Account self-service ──────────────────────────────────────────────

  getUser(auth: AuthContext): User {
    const user = this.users.findById(auth.userId);

    if (!user) throw AppError.unauthenticated();

    return user;
  }

  updateProfile(auth: AuthContext, name: string): User {
    this.users.updateProfile(auth.userId, name.trim());
    return this.getUser(auth);
  }

  /** Requires the current password; signs out every other session (assume compromise). */
  async changePassword(
    auth: AuthContext,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    const user = this.getUser(auth);
    this.throttle.assertNotLocked(user.email);

    if (!(await this.hasher.verify(user.passwordHash, currentPassword))) {
      this.throttle.recordFailure(user.email);
      throw new AppError(ErrorCode.INVALID_CREDENTIALS, 'Current password is incorrect', {
        status: 400,
      });
    }

    if (currentPassword === newPassword) {
      throw AppError.validation('New password must be different from the current one');
    }

    this.assertPasswordAcceptable(newPassword, { email: user.email, name: user.name });

    this.users.updatePassword(user.id, await this.hasher.hash(newPassword), { rotated: true });
    const revoked = this.sessions.revokeAllForUser(user.id, 'password_changed', auth.sessionId);

    this.throttle.reset(user.email);
    this.logger.info({ userId: user.id, revokedSessions: revoked }, 'Password changed');
  }

  listSessions(auth: AuthContext): AuthSession[] {
    return this.sessions.listActiveForUser(auth.userId);
  }

  revokeSession(auth: AuthContext, sessionId: string): void {
    const session = this.sessions.findById(sessionId);

    // Someone else's session id is indistinguishable from a non-existent one.
    if (!session || session.userId !== auth.userId || session.revokedAt) {
      throw AppError.notFound('Session', sessionId);
    }

    this.sessions.revoke(sessionId, auth.sessionId === sessionId ? 'logout' : 'revoked_by_user');
  }

  revokeOtherSessions(auth: AuthContext): number {
    return this.sessions.revokeAllForUser(auth.userId, 'revoked_by_user', auth.sessionId);
  }

  purgeExpired(): { sessions: number; loginAttempts: number } {
    return { sessions: this.sessions.purgeExpired(), loginAttempts: this.throttle.purgeExpired() };
  }

  // ─── Internals ─────────────────────────────────────────────────────────

  private async startSession(user: User, client: ClientInfo): Promise<IssuedSession> {
    const now = Date.now();
    const absoluteExpiresAt = new Date(now + this.settings.refreshAbsoluteTtlMs).toISOString();
    const idleExpiresAt = this.nextIdleExpiry(absoluteExpiresAt);
    const refreshToken = RefreshTokens.generate();

    const session = this.sessions.create(
      { id: randomUUID(), userId: user.id, idleExpiresAt, absoluteExpiresAt, ...client },
      RefreshTokens.hash(refreshToken),
    );

    // Every new session is a sign-in, whether it came from login or registration.
    this.users.recordLogin(user.id);

    const access = await this.signAccess(user, session.id);

    return {
      user,
      accessToken: access.token,
      accessTokenExpiresAt: access.expiresAt,
      refreshToken,
      refreshTokenExpiresAt: idleExpiresAt,
    };
  }

  private signAccess(user: User, sessionId: string): Promise<SignedToken> {
    return this.tokens.signAccessToken({ userId: user.id, sessionId, role: user.role });
  }

  private resolveSession(sessionId: string, userId: string): AuthContext {
    const active = this.sessions.findActiveWithUser(sessionId);

    if (!active || active.user.id !== userId) {
      throw AppError.unauthenticated(
        ErrorCode.SESSION_REVOKED,
        'Session has ended. Please sign in again',
      );
    }

    return { userId: active.user.id, role: active.user.role, sessionId: active.session.id };
  }

  private assertSessionUsable(session: AuthSession, tokenExpiresAt: string): void {
    const now = Date.now();
    const expired =
      new Date(tokenExpiresAt).getTime() <= now ||
      new Date(session.idleExpiresAt).getTime() <= now ||
      new Date(session.absoluteExpiresAt).getTime() <= now;

    if (session.revokedAt || expired) {
      throw AppError.unauthenticated(
        ErrorCode.SESSION_REVOKED,
        'Session has ended. Please sign in again',
      );
    }
  }

  /** Sliding idle expiry, never beyond the session's absolute lifetime. */
  private nextIdleExpiry(absoluteExpiresAt: string): string {
    const idle = Date.now() + this.settings.refreshIdleTtlMs;
    return new Date(Math.min(idle, new Date(absoluteExpiresAt).getTime())).toISOString();
  }

  private assertPasswordAcceptable(
    password: string,
    context: { email: string; name: string },
  ): void {
    const problem = checkPassword(password, context);

    if (problem) {
      throw AppError.validation(problem, { fields: [{ field: 'password', message: problem }] });
    }
  }
}

/** `jane.doe@example.com` → `j***@example.com`; keeps logs useful without storing PII. */
function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 1)}***@${domain}`;
}

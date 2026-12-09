export const ROLES = ['admin', 'user'] as const;
export type Role = (typeof ROLES)[number];

export const USER_STATUSES = ['active', 'disabled'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export interface User {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: Role;
  status: UserStatus;
  passwordChangedAt: string;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSession {
  id: string;
  userId: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string;
  idleExpiresAt: string;
  absoluteExpiresAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
}

/**
 * The authenticated principal attached to a request. Role is read from the database on
 * every request (not trusted from the token), so demotions take effect immediately.
 */
export interface AuthContext {
  userId: string;
  role: Role;
  sessionId: string;
}

export interface ClientInfo {
  userAgent: string | null;
  ipAddress: string | null;
}

/** What a successful login/register/refresh hands back to the HTTP layer. */
export interface IssuedSession {
  user: User;
  accessToken: string;
  accessTokenExpiresAt: string;
  /** Opaque value for the httpOnly cookie. Never returned in a response body. */
  refreshToken: string;
  refreshTokenExpiresAt: string;
}

export const isAdmin = (auth: AuthContext): boolean => auth.role === 'admin';

import type { AuthSession, IssuedSession, User } from './auth.types.js';

/** Public user shape. The password hash never leaves the repository layer's callers. */
export function presentUser(user: User) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    status: user.status,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

export type UserDto = ReturnType<typeof presentUser>;

/** Body of login/register/refresh responses. The refresh token travels only in its cookie. */
export function presentIssuedSession(issued: IssuedSession) {
  return {
    user: presentUser(issued.user),
    accessToken: issued.accessToken,
    tokenType: 'Bearer' as const,
    expiresAt: issued.accessTokenExpiresAt,
  };
}

export function presentSession(session: AuthSession, currentSessionId: string) {
  return {
    id: session.id,
    current: session.id === currentSessionId,
    device: describeUserAgent(session.userAgent),
    userAgent: session.userAgent,
    ipAddress: session.ipAddress,
    createdAt: session.createdAt,
    lastUsedAt: session.lastUsedAt,
    expiresAt: session.idleExpiresAt,
  };
}

/** Small, dependency-free "Chrome on Windows" style summary for the sessions list. */
export function describeUserAgent(userAgent: string | null): string {
  if (!userAgent) return 'Unknown device';

  const browser =
    [
      ['Edg/', 'Edge'],
      ['OPR/', 'Opera'],
      ['Firefox/', 'Firefox'],
      ['Chrome/', 'Chrome'],
      ['Safari/', 'Safari'],
      ['curl/', 'curl'],
      ['node', 'Node.js'],
    ].find(([token]) => userAgent.includes(token as string))?.[1] ?? 'Unknown browser';

  const os =
    [
      ['Windows', 'Windows'],
      ['Android', 'Android'],
      ['iPhone', 'iOS'],
      ['iPad', 'iPadOS'],
      ['Mac OS X', 'macOS'],
      ['Linux', 'Linux'],
    ].find(([token]) => userAgent.includes(token as string))?.[1] ?? null;

  return os ? `${browser} on ${os}` : browser;
}

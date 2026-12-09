import type { CookieOptions, Request, Response } from 'express';

export const REFRESH_COOKIE_NAME = 'verbatim_rt';

/**
 * The refresh cookie is only ever sent to /api/auth (where refresh and logout live), is
 * invisible to JavaScript (httpOnly — XSS can't steal it), and is never attached to
 * cross-site requests (SameSite=Strict — CSRF can't use it).
 */
const COOKIE_PATH = '/api/auth';

export function refreshCookieOptions(secure: boolean, expiresAt?: string): CookieOptions {
  return {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: COOKIE_PATH,
    ...(expiresAt && { expires: new Date(expiresAt) }),
  };
}

export function setRefreshCookie(
  res: Response,
  token: string,
  expiresAt: string,
  secure: boolean,
): void {
  res.cookie(REFRESH_COOKIE_NAME, token, refreshCookieOptions(secure, expiresAt));
}

export function clearRefreshCookie(res: Response, secure: boolean): void {
  res.clearCookie(REFRESH_COOKIE_NAME, refreshCookieOptions(secure));
}

export function readRefreshCookie(req: Request): string | undefined {
  const value = (req.cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE_NAME];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

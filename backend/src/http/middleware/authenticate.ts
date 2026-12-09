import type { NextFunction, Request, RequestHandler, Response } from 'express';

import type { AuthService } from '../../modules/auth/auth.service.js';
import type { AuthContext, Role } from '../../modules/auth/auth.types.js';
import { AppError } from '../../shared/errors/app-error.js';

const BEARER_PATTERN = /^Bearer\s+([A-Za-z0-9\-_.]+)$/;

function readBearerToken(req: Request): string | null {
  const header = req.headers.authorization;

  if (!header) return null;

  const match = BEARER_PATTERN.exec(header);

  // A malformed Authorization header is an error, not "anonymous".
  if (!match?.[1]) throw AppError.unauthenticated(undefined, 'Malformed Authorization header');

  return match[1];
}

/** The verified caller. Only call from handlers mounted behind `requireAuth`. */
export function getAuth(req: Request): AuthContext {
  if (!req.auth) throw AppError.unauthenticated();
  return req.auth;
}

export function createAuthMiddleware(authService: AuthService) {
  /** Rejects the request with 401 unless it carries a valid access token for a live session. */
  const requireAuth: RequestHandler = async (req: Request, _res: Response, next: NextFunction) => {
    const token = readBearerToken(req);

    if (!token) throw AppError.unauthenticated();

    req.auth = await authService.authenticate(token);
    next();
  };

  /** Attaches the caller if a valid token is present; otherwise continues anonymously. */
  const optionalAuth: RequestHandler = async (req, _res, next) => {
    const token = readBearerToken(req);

    if (token) {
      req.auth = await authService.authenticate(token).catch(() => undefined);
    }

    next();
  };

  /** Role gate. Mount after `requireAuth`. */
  const requireRole =
    (...roles: Role[]): RequestHandler =>
    (req, _res, next) => {
      if (!roles.includes(getAuth(req).role)) throw AppError.forbidden();
      next();
    };

  /**
   * For media streaming/download/export routes, which browsers request via `<video src>` or
   * `<a href>` and therefore can't send an Authorization header. Accepts either a Bearer
   * token or a `?token=` media token scoped to the `:mediaId` in the path.
   */
  const requireMediaAccess: RequestHandler = async (req, _res, next) => {
    const bearer = readBearerToken(req);

    if (bearer) {
      req.auth = await authService.authenticate(bearer);
      return next();
    }

    const urlToken = typeof req.query.token === 'string' ? req.query.token : null;
    const mediaId = req.params.mediaId;

    if (!urlToken || typeof mediaId !== 'string') throw AppError.unauthenticated();

    req.auth = await authService.authenticateMediaToken(urlToken, mediaId);
    next();
  };

  return { requireAuth, optionalAuth, requireRole, requireMediaAccess };
}

export type AuthMiddleware = ReturnType<typeof createAuthMiddleware>;

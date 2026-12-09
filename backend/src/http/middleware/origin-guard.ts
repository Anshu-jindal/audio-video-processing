import type { RequestHandler } from 'express';

import { AppError } from '../../shared/errors/app-error.js';
import { ErrorCode } from '../../shared/errors/error-codes.js';

/**
 * CSRF defence for the few endpoints authenticated by a cookie (refresh, logout). The
 * refresh cookie is already `SameSite=Strict`; this is the second layer: browsers always
 * send `Origin` on cross-site POSTs, so any origin outside the allow-list is rejected.
 * Requests without an Origin header come from non-browser clients, which can't ride a
 * victim's cookies, so they're allowed.
 */
export function requireTrustedOrigin(allowedOrigins: string[]): RequestHandler {
  const allowed = new Set(allowedOrigins);

  return (req, _res, next) => {
    const origin = req.headers.origin;

    if (!origin) return next();

    const sameOrigin = origin === `${req.protocol}://${req.get('host')}`;

    if (!sameOrigin && !allowed.has(origin)) {
      throw new AppError(ErrorCode.UNTRUSTED_ORIGIN, 'Request origin is not allowed', {
        status: 403,
      });
    }

    next();
  };
}

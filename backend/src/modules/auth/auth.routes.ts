import { Router, type RequestHandler } from 'express';

import type { AuthMiddleware } from '../../http/middleware/authenticate.js';
import { rateLimit } from '../../http/middleware/rate-limit.js';
import type { AuthController } from './auth.controller.js';

export interface AuthRouterOptions {
  rateLimitEnabled: boolean;
  trustedOrigin: RequestHandler;
}

const MINUTE = 60_000;

export function createAuthRouter(
  controller: AuthController,
  { requireAuth, optionalAuth }: AuthMiddleware,
  { rateLimitEnabled, trustedOrigin }: AuthRouterOptions,
): Router {
  const router = Router();

  // Auth responses carry tokens: never cache them anywhere.
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const loginLimit = rateLimit({
    name: 'login',
    windowMs: MINUTE,
    max: 10,
    enabled: rateLimitEnabled,
  });
  const registerLimit = rateLimit({
    name: 'register',
    windowMs: 15 * MINUTE,
    max: 5,
    enabled: rateLimitEnabled,
  });
  const refreshLimit = rateLimit({
    name: 'refresh',
    windowMs: MINUTE,
    max: 30,
    enabled: rateLimitEnabled,
  });
  const passwordLimit = rateLimit({
    name: 'password',
    windowMs: 15 * MINUTE,
    max: 10,
    enabled: rateLimitEnabled,
  });

  // Public
  router.get('/config', controller.config);
  router.post('/register', registerLimit, controller.register);
  router.post('/login', loginLimit, controller.login);

  // Cookie-authenticated → CSRF origin check
  router.post('/refresh', refreshLimit, trustedOrigin, controller.refresh);
  router.post('/logout', trustedOrigin, optionalAuth, controller.logout);

  // Bearer-authenticated
  router.get('/me', requireAuth, controller.me);
  router.patch('/me', requireAuth, controller.updateProfile);
  router.post('/password', requireAuth, passwordLimit, controller.changePassword);
  router.get('/sessions', requireAuth, controller.listSessions);
  router.post('/sessions/revoke-others', requireAuth, controller.revokeOtherSessions);
  router.delete('/sessions/:sessionId', requireAuth, controller.revokeSession);

  return router;
}

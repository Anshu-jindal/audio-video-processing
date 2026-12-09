import { Router } from 'express';

import type { AuthMiddleware } from '../../http/middleware/authenticate.js';
import type { AdminController } from './admin.controller.js';

/** Mounted at `/api/admin`. Every route requires an authenticated administrator. */
export function createAdminRouter(
  controller: AdminController,
  { requireAuth, requireRole }: AuthMiddleware,
): Router {
  const router = Router();

  router.use(requireAuth, requireRole('admin'));

  router.get('/users', controller.listUsers);
  router.patch('/users/:userId', controller.updateUser);
  router.post('/users/:userId/revoke-sessions', controller.revokeUserSessions);

  router.get('/settings', controller.getSettings);
  router.patch('/settings', controller.updateSettings);

  return router;
}

import { Router, type RequestHandler } from 'express';

import type { AuthMiddleware } from '../../http/middleware/authenticate.js';
import type { MediaController } from './media.controller.js';

export function createMediaRouter(
  controller: MediaController,
  uploadMiddleware: RequestHandler,
  { requireAuth, requireRole, requireMediaAccess }: AuthMiddleware,
): Router {
  const router = Router();

  router.get('/', requireAuth, controller.list);
  // Authenticate *before* multer: anonymous uploads are rejected before a byte hits disk.
  router.post('/', requireAuth, uploadMiddleware, controller.upload);
  router.post('/import', requireAuth, requireRole('admin'), controller.importFromPath);

  router.get('/:mediaId', requireAuth, controller.getById);
  router.delete('/:mediaId', requireAuth, controller.delete);
  // Loaded by <video>/<audio>/<a download>: accepts a Bearer token or a scoped media token.
  router.get('/:mediaId/content', requireMediaAccess, controller.streamContent);

  return router;
}

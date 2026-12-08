import { Router, type RequestHandler } from 'express';

import type { MediaController } from './media.controller.js';

export function createMediaRouter(
  controller: MediaController,
  uploadMiddleware: RequestHandler,
): Router {
  const router = Router();

  router.get('/', controller.list);
  router.post('/', uploadMiddleware, controller.upload);
  router.post('/import', controller.importFromPath);

  router.get('/:mediaId', controller.getById);
  router.delete('/:mediaId', controller.delete);
  router.get('/:mediaId/content', controller.streamContent);

  return router;
}

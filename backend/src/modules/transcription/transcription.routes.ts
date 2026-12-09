import { Router } from 'express';

import type { AuthMiddleware } from '../../http/middleware/authenticate.js';
import type { TranscriptionController } from './transcription.controller.js';

/**
 * Mounted at `/api`: transcription resources are nested under media, jobs are top-level.
 * Auth is applied per route (not `router.use`) so unrelated `/api/*` paths aren't affected.
 */
export function createTranscriptionRouter(
  controller: TranscriptionController,
  { requireAuth, requireMediaAccess }: AuthMiddleware,
): Router {
  const router = Router();

  router.post('/media/:mediaId/transcriptions', requireAuth, controller.create);
  router.get('/media/:mediaId/transcriptions', requireAuth, controller.listForMedia);
  // Exports are opened as plain links (download menu), so a scoped media token is accepted too.
  router.get('/media/:mediaId/transcript', requireMediaAccess, controller.getTranscript);

  router.get('/jobs/:jobId', requireAuth, controller.getJob);
  router.post('/jobs/:jobId/cancel', requireAuth, controller.cancelJob);

  return router;
}

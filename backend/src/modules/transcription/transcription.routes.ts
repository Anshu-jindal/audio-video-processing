import { Router } from 'express';

import type { TranscriptionController } from './transcription.controller.js';

/** Mounted at `/api`: transcription resources are nested under media, jobs are top-level. */
export function createTranscriptionRouter(controller: TranscriptionController): Router {
  const router = Router();

  router.post('/media/:mediaId/transcriptions', controller.create);
  router.get('/media/:mediaId/transcriptions', controller.listForMedia);
  router.get('/media/:mediaId/transcript', controller.getTranscript);

  router.get('/jobs/:jobId', controller.getJob);
  router.post('/jobs/:jobId/cancel', controller.cancelJob);

  return router;
}

import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { randomUUID } from 'node:crypto';

import type { Container } from './container.js';
import { createErrorHandler, notFoundHandler } from './http/middleware/error-handler.js';
import { createUploadMiddleware } from './http/middleware/upload.js';
import { createHealthRouter } from './modules/health/health.routes.js';
import { createMediaRouter } from './modules/media/media.routes.js';
import { createTranscriptionRouter } from './modules/transcription/transcription.routes.js';

/** Build the Express application. Has no side effects beyond wiring, so tests can use it directly. */
export function createApp(container: Container): Express {
  const { config, logger, controllers, services } = container;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  app.use(
    helmet({
      // Media is consumed cross-origin by the dev frontend.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(
    cors({ origin: config.corsOrigins, exposedHeaders: ['Location', 'Content-Disposition'] }),
  );

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const id = (req.headers['x-request-id'] as string | undefined) ?? randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      // Range requests during playback are extremely chatty; keep them out of info logs.
      customLogLevel: (req, res, error) => {
        if (error || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return req.url?.includes('/content') || req.url?.startsWith('/api/jobs') ? 'debug' : 'info';
      },
      autoLogging: config.env !== 'test',
    }),
  );

  app.use(express.json({ limit: '100kb' }));

  const upload = createUploadMiddleware({
    tempDir: container.uploadTempDir,
    maxBytes: config.upload.maxBytes,
  });

  app.use('/api/health', createHealthRouter(services.health));
  app.use('/api/media', createMediaRouter(controllers.media, upload));
  app.use('/api', createTranscriptionRouter(controllers.transcription));

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger, config.upload.maxBytes));

  return app;
}

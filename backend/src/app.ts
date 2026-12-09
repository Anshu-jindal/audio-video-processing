import { randomUUID } from 'node:crypto';

import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';

import type { Container } from './container.js';
import { createErrorHandler, notFoundHandler } from './http/middleware/error-handler.js';
import { requireTrustedOrigin } from './http/middleware/origin-guard.js';
import { createUploadMiddleware } from './http/middleware/upload.js';
import { createAdminRouter } from './modules/admin/admin.routes.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createHealthRouter } from './modules/health/health.routes.js';
import { createMediaRouter } from './modules/media/media.routes.js';
import { createTranscriptionRouter } from './modules/transcription/transcription.routes.js';

/** Accept a caller-supplied request id only if it is short and harmless (no log injection). */
const SAFE_REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

/** Media URLs carry `?token=`; strip it so bearer credentials never reach the logs. */
const redactUrl = (url: string | undefined) => url?.replace(/([?&]token=)[^&]*/g, '$1[REDACTED]');

/** Build the Express application. Has no side effects beyond wiring, so tests can use it directly. */
export function createApp(container: Container): Express {
  const { config, logger, controllers, services, authMiddleware } = container;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  app.use(
    helmet({
      // Media is consumed cross-origin by the dev frontend.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  // No `credentials: true`: the refresh cookie is only meant for same-origin requests
  // (the SPA is served/proxied from the API origin). Bearer tokens don't need it.
  app.use(
    cors({ origin: config.corsOrigins, exposedHeaders: ['Location', 'Content-Disposition'] }),
  );

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const supplied = req.headers['x-request-id'];
        const id =
          typeof supplied === 'string' && SAFE_REQUEST_ID.test(supplied) ? supplied : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          url: redactUrl(req.url),
        }),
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
  app.use(cookieParser());

  const upload = createUploadMiddleware({
    tempDir: container.uploadTempDir,
    maxBytes: config.upload.maxBytes,
  });

  app.use(
    '/api/auth',
    createAuthRouter(controllers.auth, authMiddleware, {
      rateLimitEnabled: config.auth.rateLimitEnabled,
      trustedOrigin: requireTrustedOrigin(config.corsOrigins),
    }),
  );
  app.use('/api/admin', createAdminRouter(controllers.admin, authMiddleware));
  app.use('/api/health', createHealthRouter(services.health, authMiddleware));
  app.use('/api/media', createMediaRouter(controllers.media, upload, authMiddleware));
  app.use('/api', createTranscriptionRouter(controllers.transcription, authMiddleware));

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger, config.upload.maxBytes));

  return app;
}

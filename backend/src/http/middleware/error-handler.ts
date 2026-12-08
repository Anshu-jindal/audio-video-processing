import type { ErrorRequestHandler, RequestHandler } from 'express';
import multer from 'multer';

import { AppError, isAppError } from '../../shared/errors/app-error.js';
import { ErrorCode } from '../../shared/errors/error-codes.js';
import type { Logger } from '../../shared/logger.js';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(
    new AppError(ErrorCode.NOT_FOUND, `Route ${req.method} ${req.path} does not exist`, {
      status: 404,
    }),
  );
};

/** Convert framework/library errors into AppErrors so the response shape is uniform. */
function normalizeError(error: unknown, maxUploadBytes: number): AppError {
  if (isAppError(error)) {
    return error;
  }

  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return new AppError(
        ErrorCode.FILE_TOO_LARGE,
        `File exceeds the maximum upload size of ${Math.round(maxUploadBytes / 1024 / 1024)} MB`,
        { status: 413 },
      );
    }

    return AppError.validation(`Invalid upload: ${error.message}`, { field: error.field });
  }

  const message = error instanceof Error ? error.message : '';

  if (/request aborted|unexpected end of form|ECONNRESET/i.test(message)) {
    return new AppError(
      ErrorCode.UPLOAD_INTERRUPTED,
      'The upload was interrupted before it completed',
      {
        status: 400,
      },
    );
  }

  if (error instanceof SyntaxError && 'body' in error) {
    return AppError.validation('Request body is not valid JSON');
  }

  return new AppError(ErrorCode.INTERNAL_ERROR, 'An unexpected error occurred', {
    status: 500,
    cause: error,
  });
}

export function createErrorHandler(logger: Logger, maxUploadBytes: number): ErrorRequestHandler {
  return (error, req, res, _next) => {
    const appError = normalizeError(error, maxUploadBytes);

    if (appError.status >= 500) {
      logger.error({ err: error, requestId: req.id }, 'Request failed');
    } else {
      logger.debug({ code: appError.code, requestId: req.id }, appError.message);
    }

    if (res.headersSent) {
      res.end();
      return;
    }

    res.status(appError.status).json({
      error: {
        code: appError.code,
        message: appError.message,
        ...(appError.details !== undefined && { details: appError.details }),
        requestId: req.id,
      },
    });
  };
}

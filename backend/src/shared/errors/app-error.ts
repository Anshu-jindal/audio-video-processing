import { ErrorCode } from './error-codes.js';

export interface AppErrorOptions {
  /** HTTP status used when the error reaches the API boundary. */
  status?: number;
  /** Whether a background job failing with this error may be retried. */
  retryable?: boolean;
  /** Extra structured context, safe to expose to clients. */
  details?: unknown;
  cause?: unknown;
}

/**
 * Base class for every expected (operational) error in the system.
 * Anything that is *not* an AppError is treated as an unexpected bug.
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly retryable: boolean;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, options: AppErrorOptions = {}) {
    super(message, { cause: options.cause });

    this.name = 'AppError';
    this.code = code;
    this.status = options.status ?? 500;
    this.retryable = options.retryable ?? false;
    this.details = options.details;
  }

  static notFound(resource: string, id: string): AppError {
    return new AppError(ErrorCode.NOT_FOUND, `${resource} '${id}' was not found`, { status: 404 });
  }

  static validation(message: string, details?: unknown): AppError {
    return new AppError(ErrorCode.VALIDATION_ERROR, message, { status: 400, details });
  }

  static conflict(message: string, details?: unknown): AppError {
    return new AppError(ErrorCode.CONFLICT, message, { status: 409, details });
  }

  static unauthenticated(
    code: ErrorCode = ErrorCode.UNAUTHENTICATED,
    message = 'Authentication is required',
  ): AppError {
    return new AppError(code, message, { status: 401 });
  }

  static forbidden(message = 'You do not have permission to perform this action'): AppError {
    return new AppError(ErrorCode.FORBIDDEN, message, { status: 403 });
  }
}

export const isAppError = (error: unknown): error is AppError => error instanceof AppError;

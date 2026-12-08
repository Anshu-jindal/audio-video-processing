export interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
    requestId?: string;
  };
}

/** Normalised error for every failed API call (HTTP error, network failure, abort). */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly details?: unknown,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  static fromBody(status: number, body: ApiErrorBody | null): ApiError {
    return new ApiError(
      body?.error?.code ?? 'HTTP_ERROR',
      body?.error?.message ?? `Request failed with status ${status}`,
      status,
      body?.error?.details,
      body?.error?.requestId,
    );
  }

  static network(): ApiError {
    return new ApiError(
      'NETWORK_ERROR',
      'Unable to reach the server. Check your connection and try again.',
      0,
    );
  }

  static aborted(): ApiError {
    return new ApiError('ABORTED', 'The request was cancelled.', 0);
  }

  get isNetworkError(): boolean {
    return this.code === 'NETWORK_ERROR';
  }

  get isAborted(): boolean {
    return this.code === 'ABORTED';
  }
}

/** Human-friendly message for any thrown value. */
export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError || error instanceof Error) {
    return error.message;
  }

  return 'Something went wrong. Please try again.';
}

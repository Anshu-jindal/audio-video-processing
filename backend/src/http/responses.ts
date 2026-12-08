import type { Response } from 'express';

/**
 * Response envelope used by every JSON endpoint:
 *   success → { data, meta? }
 *   error   → { error: { code, message, details?, requestId } }   (see error-handler)
 */
export function sendData<T>(
  res: Response,
  data: T,
  status = 200,
  meta?: Record<string, unknown>,
): void {
  res.status(status).json(meta ? { data, meta } : { data });
}

import type { RequestHandler } from 'express';

import { AppError } from '../../shared/errors/app-error.js';
import { ErrorCode } from '../../shared/errors/error-codes.js';

export interface RateLimitOptions {
  /** Bucket name, so different endpoints don't share a budget. */
  name: string;
  windowMs: number;
  max: number;
  enabled?: boolean;
}

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Fixed-window, per-IP rate limiter kept in memory. Sufficient for a single API process;
 * with several processes behind a load balancer, move the counters to Redis (or enforce at
 * the gateway) so the limit is global.
 */
export function rateLimit({
  name,
  windowMs,
  max,
  enabled = true,
}: RateLimitOptions): RequestHandler {
  const buckets = new Map<string, Bucket>();

  // Periodically drop expired buckets so memory can't grow without bound.
  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(key);
  }, windowMs);
  sweeper.unref();

  return (req, res, next) => {
    if (!enabled) return next();

    const now = Date.now();
    const key = `${name}:${req.ip ?? 'unknown'}`;
    let bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;

    const remaining = Math.max(0, max - bucket.count);
    const retryAfterSeconds = Math.ceil((bucket.resetAt - now) / 1000);

    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(retryAfterSeconds));

    if (bucket.count > max) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      throw new AppError(ErrorCode.RATE_LIMITED, 'Too many requests. Please slow down', {
        status: 429,
        details: { retryAfterSeconds },
      });
    }

    next();
  };
}

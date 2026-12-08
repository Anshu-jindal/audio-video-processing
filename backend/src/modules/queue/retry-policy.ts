const MAX_DELAY_MS = 10 * 60_000;
const JITTER_RATIO = 0.2;

/**
 * Exponential backoff with ±20 % jitter: base, 2×base, 4×base … capped at 10 minutes.
 * Jitter prevents many failed jobs from retrying in lock-step against a recovering resource.
 */
export function computeRetryDelayMs(
  attempt: number,
  baseDelayMs: number,
  random: () => number = Math.random,
): number {
  const exponential = baseDelayMs * 2 ** Math.max(0, attempt - 1);
  const capped = Math.min(exponential, MAX_DELAY_MS);
  const jitter = capped * JITTER_RATIO * (random() * 2 - 1);

  return Math.max(0, Math.round(capped + jitter));
}

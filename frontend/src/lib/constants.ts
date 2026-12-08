/** How often active (queued/processing) items are re-fetched. */
export const ACTIVE_POLL_INTERVAL_MS = 1_500;

/** Partial transcripts are refreshed a little less aggressively. */
export const TRANSCRIPT_POLL_INTERVAL_MS = 3_000;

export const HEALTH_POLL_INTERVAL_MS = 30_000;

export const LIBRARY_PAGE_SIZE = 10;

/** Maximum number of files uploaded in parallel from one drop. */
export const MAX_PARALLEL_UPLOADS = 2;

export const SEEK_STEP_SECONDS = 5;

export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

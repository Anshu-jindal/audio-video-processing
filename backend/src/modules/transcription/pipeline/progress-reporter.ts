import type { JobStage } from '../transcription.types.js';

/**
 * Each stage owns a slice of the overall 0 → 1 progress bar. Transcription dominates
 * wall-clock time, so it gets the largest share.
 */
export const STAGE_WEIGHTS: Record<JobStage, readonly [start: number, end: number]> = {
  preparing_playback: [0, 0.1],
  extracting_audio: [0.1, 0.2],
  transcribing: [0.2, 0.97],
  finalizing: [0.97, 1],
};

/** Map progress *within* a stage (0 → 1) to overall job progress. */
export function overallProgress(stage: JobStage, stageFraction: number): number {
  const [start, end] = STAGE_WEIGHTS[stage];
  const clamped = Math.min(1, Math.max(0, stageFraction));

  return start + (end - start) * clamped;
}

/**
 * Throttles progress persistence: FFmpeg reports several times per second, but writing
 * every tick to the database is wasteful. Stage changes are always written immediately.
 */
export class ProgressReporter {
  private lastStage: JobStage | null = null;
  private lastWriteAt = 0;

  constructor(
    private readonly persist: (stage: JobStage, progress: number) => void,
    private readonly minIntervalMs = 750,
  ) {}

  report(stage: JobStage, stageFraction: number): void {
    const now = Date.now();
    const stageChanged = stage !== this.lastStage;

    if (!stageChanged && now - this.lastWriteAt < this.minIntervalMs) {
      return;
    }

    this.lastStage = stage;
    this.lastWriteAt = now;
    this.persist(stage, overallProgress(stage, stageFraction));
  }
}

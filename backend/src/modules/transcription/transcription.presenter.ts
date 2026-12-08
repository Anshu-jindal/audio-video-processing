import type { TranscriptView } from './transcription.service.js';
import type { TranscriptionJob } from './transcription.types.js';

/** Public representation of a job. Internal scheduling fields (run_after) stay private. */
export function presentJob(job: TranscriptionJob) {
  return {
    id: job.id,
    mediaId: job.mediaId,
    status: job.status,
    stage: job.stage,
    progress: Math.round(job.progress * 1000) / 1000,
    attempts: job.attempts,
    maxAttempts: job.maxAttempts,
    chunks:
      job.chunkCount === null ? null : { total: job.chunkCount, completed: job.chunksCompleted },
    model: job.model,
    language: job.language,
    error: job.errorCode ? { code: job.errorCode, message: job.errorMessage } : null,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

export type JobDto = ReturnType<typeof presentJob>;

export function presentTranscript({ transcript, job, segments, isPartial }: TranscriptView) {
  return {
    id: transcript.id,
    mediaId: transcript.mediaId,
    jobId: transcript.jobId,
    status: job.status,
    isPartial,
    language: transcript.language,
    model: transcript.model,
    segmentCount: segments.length,
    wordCount: isPartial ? null : transcript.wordCount,
    createdAt: transcript.createdAt,
    completedAt: transcript.completedAt,
    segments: segments.map((segment) => ({
      id: segment.seq,
      startMs: segment.startMs,
      endMs: segment.endMs,
      text: segment.text,
    })),
  };
}

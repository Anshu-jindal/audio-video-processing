export const JOB_STATUSES = ['queued', 'processing', 'completed', 'failed', 'cancelled'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const ACTIVE_JOB_STATUSES: readonly JobStatus[] = ['queued', 'processing'];

export const JOB_STAGES = [
  'preparing_playback',
  'extracting_audio',
  'transcribing',
  'finalizing',
] as const;
export type JobStage = (typeof JOB_STAGES)[number];

export interface TranscriptionJob {
  id: string;
  mediaId: string;
  status: JobStatus;
  stage: JobStage | null;
  /** 0 → 1 across all stages. */
  progress: number;
  attempts: number;
  maxAttempts: number;
  runAfter: string;
  chunkCount: number | null;
  chunksCompleted: number;
  model: string;
  language: string;
  errorCode: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Transcript {
  id: string;
  jobId: string;
  mediaId: string;
  language: string;
  model: string;
  fullText: string | null;
  segmentCount: number;
  wordCount: number;
  createdAt: string;
  completedAt: string | null;
}

export interface TranscriptSegment {
  seq: number;
  startMs: number;
  endMs: number;
  text: string;
}

export type NewSegment = Omit<TranscriptSegment, 'seq'>;

export type TranscriptFormat = 'json' | 'srt' | 'vtt' | 'txt';

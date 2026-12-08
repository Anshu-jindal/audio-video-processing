/**
 * API contract types. These mirror the backend presenters
 * (backend/src/modules/** /*.presenter.ts) and the response envelope.
 */

export type MediaKind = 'audio' | 'video';

export type JobStatus = 'queued' | 'processing' | 'completed' | 'failed' | 'cancelled';

export type MediaStatus = 'idle' | JobStatus;

export type JobStage = 'preparing_playback' | 'extracting_audio' | 'transcribing' | 'finalizing';

export type PlaybackStatus = 'ready' | 'pending' | 'unavailable';

export interface Job {
  id: string;
  mediaId: string;
  status: JobStatus;
  stage: JobStage | null;
  progress: number;
  attempts: number;
  maxAttempts: number;
  chunks: { total: number; completed: number } | null;
  model: string;
  language: string;
  error: { code: string; message: string | null } | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Media {
  id: string;
  name: string;
  source: 'upload' | 'import';
  kind: MediaKind;
  extension: string;
  mimeType: string | null;
  sizeBytes: number;
  durationMs: number | null;
  format: {
    container: string | null;
    bitRate: number | null;
    audioCodec: string | null;
    sampleRate: number | null;
    channels: number | null;
    videoCodec: string | null;
    width: number | null;
    height: number | null;
  };
  playback: {
    url: string;
    originalUrl: string;
    status: PlaybackStatus;
    converted: boolean;
  };
  status: MediaStatus;
  latestJob: Job | null;
  createdAt: string;
  updatedAt: string;
}

export interface Segment {
  id: number;
  startMs: number;
  endMs: number;
  text: string;
}

export interface Transcript {
  id: string;
  mediaId: string;
  jobId: string;
  status: JobStatus;
  isPartial: boolean;
  language: string;
  model: string;
  segmentCount: number;
  wordCount: number | null;
  createdAt: string;
  completedAt: string | null;
  segments: Segment[];
}

export interface DependencyCheck {
  ok: boolean;
  detail: string;
}

export interface Health {
  status: 'ok' | 'degraded';
  capabilities: { upload: boolean; transcription: boolean };
  checks: Record<'database' | 'ffmpeg' | 'ffprobe' | 'whisperFilter' | 'model', DependencyCheck>;
  queue: { running: number; concurrency: number };
  limits: {
    maxUploadBytes: number;
    syncMaxDurationMs: number;
    supportedExtensions: { audio: string[]; video: string[] };
  };
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  items: T[];
  meta: PageMeta;
}

export type TranscriptExportFormat = 'srt' | 'vtt' | 'txt';

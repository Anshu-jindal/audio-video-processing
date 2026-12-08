import type { JobStage, Media, MediaStatus } from '@/lib/api/types';

export const isActiveStatus = (status: MediaStatus | undefined): boolean =>
  status === 'queued' || status === 'processing';

export const STATUS_LABELS: Record<MediaStatus, string> = {
  idle: 'Not transcribed',
  queued: 'Queued',
  processing: 'Transcribing',
  completed: 'Ready',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export const STAGE_LABELS: Record<JobStage, string> = {
  preparing_playback: 'Preparing playback',
  extracting_audio: 'Extracting audio',
  transcribing: 'Transcribing speech',
  finalizing: 'Finalizing',
};

export const STAGE_ORDER: readonly JobStage[] = [
  'preparing_playback',
  'extracting_audio',
  'transcribing',
  'finalizing',
];

/** Short label describing what is happening right now, e.g. "Transcribing · 42%". */
export function describeProgress(media: Pick<Media, 'status' | 'latestJob'>): string {
  const job = media.latestJob;

  if (media.status === 'queued') {
    return job && job.attempts > 0
      ? `Retrying (attempt ${job.attempts + 1} of ${job.maxAttempts})`
      : 'Waiting in queue';
  }

  if (media.status === 'processing' && job?.stage) {
    return `${STAGE_LABELS[job.stage]} · ${Math.round(job.progress * 100)}%`;
  }

  return STATUS_LABELS[media.status];
}

/** Friendly explanation for backend error codes surfaced on failed jobs. */
export function explainJobError(
  code: string | undefined,
  fallback: string | null | undefined,
): string {
  switch (code) {
    case 'MEDIA_CORRUPTED':
      return 'The file appears to be corrupted or incomplete, so its audio could not be decoded.';
    case 'NO_AUDIO_STREAM':
      return 'This file has no audio track, so there is nothing to transcribe.';
    case 'MODEL_UNAVAILABLE':
      return 'The speech model is not installed on the server. Ask an administrator to run "npm run models:download".';
    case 'FFMPEG_UNAVAILABLE':
      return 'FFmpeg is not available on the server, so media cannot be processed right now.';
    case 'PROCESS_TIMEOUT':
      return 'Processing took longer than the allowed time limit.';
    default:
      return fallback ?? 'Transcription failed for an unknown reason.';
  }
}

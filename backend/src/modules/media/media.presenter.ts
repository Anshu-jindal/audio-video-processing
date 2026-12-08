import { presentJob } from '../transcription/transcription.presenter.js';
import type { TranscriptionJob } from '../transcription/transcription.types.js';
import type { MediaFile } from './media.types.js';
import { planPlayback } from './playback-planner.js';

export type MediaStatus = 'idle' | TranscriptionJob['status'];

/**
 * Public representation of a media file. Storage keys and filesystem paths are never
 * exposed — clients use `contentUrl` instead.
 */
export function presentMedia(media: MediaFile, latestJob: TranscriptionJob | null) {
  const status: MediaStatus = latestJob?.status ?? 'idle';
  const isActive = status === 'queued' || status === 'processing';
  const needsConversion = planPlayback(media) !== null;

  /*
   * ready       – the browser can play `playback.url` now
   * pending     – a browser-compatible copy is being produced by the active job
   * unavailable – the format can't be played in-browser (download the original instead)
   */
  const playbackStatus =
    !needsConversion || media.playbackKey ? 'ready' : isActive ? 'pending' : 'unavailable';

  return {
    id: media.id,
    name: media.originalName,
    source: media.source,
    kind: media.kind,
    extension: media.extension,
    mimeType: media.mimeType,
    sizeBytes: media.sizeBytes,
    durationMs: media.durationMs,
    format: {
      container: media.containerFormat,
      bitRate: media.bitRate,
      audioCodec: media.audioCodec,
      sampleRate: media.audioSampleRate,
      channels: media.audioChannels,
      videoCodec: media.videoCodec,
      width: media.videoWidth,
      height: media.videoHeight,
    },
    playback: {
      url: `/api/media/${media.id}/content`,
      originalUrl: `/api/media/${media.id}/content?variant=original`,
      status: playbackStatus,
      converted: media.playbackKey !== null,
    },
    status,
    latestJob: latestJob ? presentJob(latestJob) : null,
    createdAt: media.createdAt,
    updatedAt: media.updatedAt,
  };
}

export type MediaDto = ReturnType<typeof presentMedia>;

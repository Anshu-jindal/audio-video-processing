import type { User } from '../auth/auth.types.js';
import { presentJob } from '../transcription/transcription.presenter.js';
import type { TranscriptionJob } from '../transcription/transcription.types.js';
import type { MediaFile } from './media.types.js';
import { planPlayback } from './playback-planner.js';

export type MediaStatus = 'idle' | TranscriptionJob['status'];

/**
 * Ready-to-use URLs carrying a short-lived token scoped to this one file. Browsers load
 * media through `<video src>` / `<a href>`, which can't send an Authorization header.
 */
export interface MediaLinks {
  stream: string;
  original: string;
  download: string;
  transcript: { srt: string; vtt: string; txt: string };
  expiresAt: string;
}

export function buildMediaLinks(mediaId: string, token: string, expiresAt: string): MediaLinks {
  const base = `/api/media/${mediaId}`;
  const t = `token=${encodeURIComponent(token)}`;

  return {
    stream: `${base}/content?${t}`,
    original: `${base}/content?variant=original&${t}`,
    download: `${base}/content?variant=original&download=true&${t}`,
    transcript: {
      srt: `${base}/transcript?format=srt&download=true&${t}`,
      vtt: `${base}/transcript?format=vtt&${t}`,
      txt: `${base}/transcript?format=txt&download=true&${t}`,
    },
    expiresAt,
  };
}

/**
 * Public representation of a media file. Storage keys and filesystem paths are never
 * exposed — clients use the signed `playback`/`links` URLs instead.
 */
export function presentMedia(
  media: MediaFile,
  latestJob: TranscriptionJob | null,
  { links, owner }: { links: MediaLinks; owner: User | null },
) {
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
    owner: owner ? { id: owner.id, name: owner.name, email: owner.email } : null,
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
      url: links.stream,
      originalUrl: links.original,
      status: playbackStatus,
      converted: media.playbackKey !== null,
    },
    links,
    status,
    latestJob: latestJob ? presentJob(latestJob) : null,
    createdAt: media.createdAt,
    updatedAt: media.updatedAt,
  };
}

export type MediaDto = ReturnType<typeof presentMedia>;

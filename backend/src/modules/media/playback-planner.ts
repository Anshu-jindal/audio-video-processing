import type { PlaybackPlan } from '../../infrastructure/ffmpeg/playback-preparer.js';
import type { MediaFile } from './media.types.js';

/** Codecs that every evergreen browser decodes inside an MP4 container. */
const BROWSER_VIDEO_CODECS = new Set(['h264', 'av1', 'vp9']);
const BROWSER_MP4_AUDIO_CODECS = new Set(['aac', 'mp3', 'opus', 'flac']);

/** Containers browsers play directly, keyed by extension. */
const DIRECT_VIDEO_EXTENSIONS = new Set(['mp4', 'm4v', 'webm']);
const DIRECT_AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'oga', 'opus']);

const BROWSER_AUDIO_CODECS = new Set(['mp3', 'aac', 'flac', 'vorbis', 'opus']);

type PlaybackInput = Pick<MediaFile, 'kind' | 'extension' | 'audioCodec' | 'videoCodec'>;

/**
 * Decide whether a file needs to be converted before it can be played in a browser.
 *
 *   null           → play the original as-is
 *   copy streams   → cheap remux into MP4 (e.g. H.264 inside MKV/MOV)
 *   encode streams → full transcode (e.g. AVI/WMV/Xvid, WMA, AMR)
 */
export function planPlayback(media: PlaybackInput): PlaybackPlan | null {
  const audioCodec = media.audioCodec ?? '';
  const isPcm = audioCodec.startsWith('pcm_');

  if (media.kind === 'audio') {
    const playable =
      DIRECT_AUDIO_EXTENSIONS.has(media.extension) &&
      (BROWSER_AUDIO_CODECS.has(audioCodec) || isPcm);

    if (playable) {
      return null;
    }

    return {
      kind: 'audio',
      extension: 'm4a',
      videoAction: null,
      audioAction: audioCodec === 'aac' ? 'copy' : 'encode',
    };
  }

  const videoCompatible = BROWSER_VIDEO_CODECS.has(media.videoCodec ?? '');
  const audioCompatibleInMp4 = BROWSER_MP4_AUDIO_CODECS.has(audioCodec);

  const webmNative =
    media.extension === 'webm' && ['vp8', 'vp9', 'av1'].includes(media.videoCodec ?? '');

  if (
    webmNative ||
    (DIRECT_VIDEO_EXTENSIONS.has(media.extension) && videoCompatible && audioCompatibleInMp4)
  ) {
    return null;
  }

  return {
    kind: 'video',
    extension: 'mp4',
    videoAction: videoCompatible ? 'copy' : 'encode',
    audioAction: audioCompatibleInMp4 ? 'copy' : 'encode',
  };
}

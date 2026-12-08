import { describe, expect, it } from 'vitest';

import { parseFfprobeOutput } from '../../src/infrastructure/ffmpeg/media-prober.js';
import { ErrorCode } from '../../src/shared/errors/error-codes.js';

const probeJson = (streams: unknown[], format: Record<string, unknown> = {}) =>
  JSON.stringify({
    streams,
    format: { format_name: 'mov,mp4', duration: '12.5', bit_rate: '128000', ...format },
  });

describe('parseFfprobeOutput', () => {
  it('maps an audio-only file', () => {
    const result = parseFfprobeOutput(
      probeJson([{ codec_type: 'audio', codec_name: 'mp3', sample_rate: '44100', channels: 2 }], {
        format_name: 'mp3',
      }),
    );

    expect(result).toEqual({
      kind: 'audio',
      containerFormat: 'mp3',
      durationMs: 12_500,
      bitRate: 128_000,
      audio: { codec: 'mp3', sampleRate: 44_100, channels: 2 },
      video: null,
    });
  });

  it('maps a video file with resolution and codecs', () => {
    const result = parseFfprobeOutput(
      probeJson([
        { codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080 },
        { codec_type: 'audio', codec_name: 'aac', sample_rate: '48000', channels: 2 },
      ]),
    );

    expect(result.kind).toBe('video');
    expect(result.video).toEqual({ codec: 'h264', width: 1920, height: 1080 });
  });

  it('treats embedded album art as audio, not video', () => {
    const result = parseFfprobeOutput(
      probeJson([
        { codec_type: 'audio', codec_name: 'mp3', sample_rate: '44100', channels: 2 },
        { codec_type: 'video', codec_name: 'mjpeg', disposition: { attached_pic: 1 } },
      ]),
    );

    expect(result.kind).toBe('audio');
    expect(result.video).toBeNull();
  });

  it('falls back to the stream duration when the container has none', () => {
    const result = parseFfprobeOutput(
      probeJson(
        [
          {
            codec_type: 'audio',
            codec_name: 'aac',
            sample_rate: '48000',
            channels: 1,
            duration: '3.25',
          },
        ],
        {
          duration: 'N/A',
        },
      ),
    );

    expect(result.durationMs).toBe(3_250);
  });

  it('rejects files without an audio track', () => {
    expect(() =>
      parseFfprobeOutput(probeJson([{ codec_type: 'video', codec_name: 'h264' }])),
    ).toThrowError(expect.objectContaining({ code: ErrorCode.NO_AUDIO_STREAM, status: 422 }));
  });

  it('rejects audio streams with no sample rate (garbage detected as MP3)', () => {
    expect(() =>
      parseFfprobeOutput(
        probeJson([{ codec_type: 'audio', codec_name: 'mp3', sample_rate: '0', channels: 0 }]),
      ),
    ).toThrowError(expect.objectContaining({ code: ErrorCode.MEDIA_CORRUPTED }));
  });

  it('rejects malformed JSON', () => {
    expect(() => parseFfprobeOutput('{not json')).toThrowError(
      expect.objectContaining({ code: ErrorCode.MEDIA_CORRUPTED }),
    );
  });
});

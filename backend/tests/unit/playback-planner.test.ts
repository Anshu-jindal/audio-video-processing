import { describe, expect, it } from 'vitest';

import { planPlayback } from '../../src/modules/media/playback-planner.js';

describe('planPlayback', () => {
  it.each([
    { kind: 'audio', extension: 'mp3', audioCodec: 'mp3', videoCodec: null },
    { kind: 'audio', extension: 'wav', audioCodec: 'pcm_s16le', videoCodec: null },
    { kind: 'audio', extension: 'flac', audioCodec: 'flac', videoCodec: null },
    { kind: 'video', extension: 'mp4', audioCodec: 'aac', videoCodec: 'h264' },
    { kind: 'video', extension: 'webm', audioCodec: 'opus', videoCodec: 'vp9' },
  ] as const)('plays $extension ($videoCodec/$audioCodec) directly', (media) => {
    expect(planPlayback(media)).toBeNull();
  });

  it('remuxes H.264/AAC inside MKV or MOV without re-encoding', () => {
    for (const extension of ['mkv', 'mov']) {
      expect(
        planPlayback({ kind: 'video', extension, audioCodec: 'aac', videoCodec: 'h264' }),
      ).toEqual({
        kind: 'video',
        extension: 'mp4',
        videoAction: 'copy',
        audioAction: 'copy',
      });
    }
  });

  it('transcodes legacy AVI codecs', () => {
    expect(
      planPlayback({ kind: 'video', extension: 'avi', audioCodec: 'mp3', videoCodec: 'mpeg4' }),
    ).toEqual({
      kind: 'video',
      extension: 'mp4',
      videoAction: 'encode',
      audioAction: 'copy',
    });
  });

  it('re-encodes only the audio when video is already compatible', () => {
    expect(
      planPlayback({ kind: 'video', extension: 'mp4', audioCodec: 'ac3', videoCodec: 'h264' }),
    ).toMatchObject({
      videoAction: 'copy',
      audioAction: 'encode',
    });
  });

  it('converts browser-unfriendly audio (WMA, AMR) to M4A', () => {
    expect(
      planPlayback({ kind: 'audio', extension: 'wma', audioCodec: 'wmav2', videoCodec: null }),
    ).toEqual({
      kind: 'audio',
      extension: 'm4a',
      videoAction: null,
      audioAction: 'encode',
    });
  });
});

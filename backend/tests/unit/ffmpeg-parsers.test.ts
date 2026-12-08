import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  parseProgressLine,
  parseSegmentList,
} from '../../src/infrastructure/ffmpeg/audio-extractor.js';
import {
  buildFilter,
  escapeFilterOptionValue,
} from '../../src/infrastructure/ffmpeg/filter-escape.js';
import { buildPlaybackArgs } from '../../src/infrastructure/ffmpeg/playback-preparer.js';
import {
  parseWhisperJsonLines,
  parseWhisperProgressLine,
} from '../../src/infrastructure/ffmpeg/whisper-transcriber.js';

describe('filter escaping', () => {
  it('escapes Windows drive colons and backslashes for both escaping levels', () => {
    expect(escapeFilterOptionValue('C:/models/a.bin')).toBe('C\\\\:/models/a.bin');
    expect(escapeFilterOptionValue('C:\\m\\a.bin')).toBe('C\\\\:\\\\\\\\m\\\\\\\\a.bin');
  });

  it('escapes filtergraph separators', () => {
    expect(escapeFilterOptionValue("a,b;c[d]'e")).toBe("a\\,b\\;c\\[d\\]\\\\\\'e");
  });

  it('builds a filter string from options', () => {
    expect(buildFilter('whisper', { model: 'm.bin', queue: 20, use_gpu: false })).toBe(
      'whisper=model=m.bin:queue=20:use_gpu=false',
    );
  });
});

describe('audio extractor parsers', () => {
  it('parses the segment muxer CSV list into absolute, ordered chunks', () => {
    const dir = path.join('tmp', 'job');
    const chunks = parseSegmentList(
      'chunk_00000.wav,0.000000,600.000000\nchunk_00001.wav,600.000000,742.5\n',
      dir,
    );

    expect(chunks).toEqual([
      { index: 0, path: path.join(dir, 'chunk_00000.wav'), startMs: 0, endMs: 600_000 },
      { index: 1, path: path.join(dir, 'chunk_00001.wav'), startMs: 600_000, endMs: 742_500 },
    ]);
  });

  it('throws on malformed list lines', () => {
    expect(() => parseSegmentList('chunk.wav', 'x')).toThrow(/Malformed/);
  });

  it('reads out_time_us progress lines', () => {
    expect(parseProgressLine('out_time_us=1500000')).toBe(1500);
    expect(parseProgressLine('frame=10')).toBeNull();
  });
});

describe('whisper output parsers', () => {
  it('parses JSON Lines and skips blank or truncated lines', () => {
    const output = [
      '{"start":0,"end":2970,"text":" Hello there.","language":"en"}',
      '',
      '{"start":2971,"end":5000,"text":"General Kenobi."}',
      '{"start":5000,"end":',
    ].join('\n');

    expect(parseWhisperJsonLines(output)).toEqual([
      { startMs: 0, endMs: 2970, text: ' Hello there.' },
      { startMs: 2971, endMs: 5000, text: 'General Kenobi.' },
    ]);
  });

  it('extracts progress from stderr', () => {
    expect(
      parseWhisperProgressLine(
        '[Parsed_whisper_0 @ 0x1] run transcription at 2971 ms, 47555/47555 samples',
      ),
    ).toBe(2971);
    expect(parseWhisperProgressLine('Stream mapping:')).toBeNull();
  });
});

describe('buildPlaybackArgs', () => {
  it('copies compatible streams (remux) and enables faststart', () => {
    const args = buildPlaybackArgs('in.mkv', 'out.mp4', {
      kind: 'video',
      extension: 'mp4',
      videoAction: 'copy',
      audioAction: 'copy',
    });

    expect(args).toEqual(
      expect.arrayContaining(['-c:v', 'copy', '-c:a', 'copy', '-movflags', '+faststart']),
    );
  });

  it('transcodes incompatible video to H.264 and audio-only files without video', () => {
    const video = buildPlaybackArgs('in.avi', 'out.mp4', {
      kind: 'video',
      extension: 'mp4',
      videoAction: 'encode',
      audioAction: 'encode',
    });
    const audio = buildPlaybackArgs('in.wma', 'out.m4a', {
      kind: 'audio',
      extension: 'm4a',
      videoAction: null,
      audioAction: 'encode',
    });

    expect(video).toEqual(expect.arrayContaining(['-c:v', 'libx264', '-c:a', 'aac']));
    expect(audio).toContain('-vn');
    expect(audio).not.toContain('libx264');
  });
});

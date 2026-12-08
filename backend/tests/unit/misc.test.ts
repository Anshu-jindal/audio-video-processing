import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { buildConfig } from '../../src/config/env.js';
import { getExtension, isSupportedExtension } from '../../src/modules/media/supported-formats.js';
import { computeRetryDelayMs } from '../../src/modules/queue/retry-policy.js';
import {
  overallProgress,
  ProgressReporter,
} from '../../src/modules/transcription/pipeline/progress-reporter.js';
import { isPathInside } from '../../src/shared/utils/fs.js';
import { parseFfmpegTimestamp } from '../../src/shared/utils/time.js';

describe('supported formats', () => {
  it('extracts lower-cased extensions', () => {
    expect(getExtension('Interview.FINAL.MP4')).toBe('mp4');
    expect(getExtension('.hidden')).toBe('');
    expect(getExtension('no-extension')).toBe('');
  });

  it.each(['mp3', 'WAV', 'aac', 'flac', 'mp4', 'avi', 'mov', 'mkv'])('accepts %s', (ext) => {
    expect(isSupportedExtension(ext)).toBe(true);
  });

  it.each(['txt', 'exe', 'pdf', ''])('rejects %j', (ext) => {
    expect(isSupportedExtension(ext)).toBe(false);
  });
});

describe('computeRetryDelayMs', () => {
  const noJitter = () => 0.5;

  it('grows exponentially from the base delay', () => {
    expect([1, 2, 3, 4].map((attempt) => computeRetryDelayMs(attempt, 1000, noJitter))).toEqual([
      1000, 2000, 4000, 8000,
    ]);
  });

  it('is capped at 10 minutes', () => {
    expect(computeRetryDelayMs(30, 1000, noJitter)).toBe(600_000);
  });

  it('applies at most ±20% jitter', () => {
    expect(computeRetryDelayMs(1, 1000, () => 0)).toBe(800);
    expect(computeRetryDelayMs(1, 1000, () => 1)).toBe(1200);
  });
});

describe('progress', () => {
  it('maps stage-relative progress onto the overall bar', () => {
    expect(overallProgress('preparing_playback', 0)).toBe(0);
    expect(overallProgress('transcribing', 0)).toBeCloseTo(0.2);
    expect(overallProgress('transcribing', 1)).toBeCloseTo(0.97);
    expect(overallProgress('finalizing', 2)).toBe(1);
  });

  it('throttles writes within a stage but always writes stage changes', () => {
    const writes: string[] = [];
    const reporter = new ProgressReporter((stage) => writes.push(stage), 10_000);

    reporter.report('extracting_audio', 0.1);
    reporter.report('extracting_audio', 0.5);
    reporter.report('transcribing', 0);

    expect(writes).toEqual(['extracting_audio', 'transcribing']);
  });
});

describe('isPathInside', () => {
  const root = path.resolve('/srv/inbox');

  it('allows nested paths', () => {
    expect(isPathInside(root, path.join(root, 'a', 'b.mp3'))).toBe(true);
  });

  it('blocks traversal and the root itself', () => {
    expect(isPathInside(root, path.join(root, '..', 'secret.txt'))).toBe(false);
    expect(isPathInside(root, root)).toBe(false);
  });
});

describe('parseFfmpegTimestamp', () => {
  it('parses HH:MM:SS.micro', () => {
    expect(parseFfmpegTimestamp('01:02:03.500000')).toBe(3_723_500);
    expect(parseFfmpegTimestamp('garbage')).toBeNull();
  });
});

describe('buildConfig', () => {
  it('applies defaults and resolves paths', () => {
    const config = buildConfig({});

    expect(config.port).toBe(4000);
    expect(config.transcription.language).toBe('en');
    expect(path.isAbsolute(config.paths.storage)).toBe(true);
    expect(config.ffmpeg.ffmpegPath).toBe('ffmpeg');
  });

  it('reports every invalid variable', () => {
    expect(() => buildConfig({ PORT: 'abc', QUEUE_CONCURRENCY: '0' })).toThrow(
      /PORT[\s\S]*QUEUE_CONCURRENCY/,
    );
  });
});

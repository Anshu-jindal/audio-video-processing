import { describe, expect, it } from 'vitest';

import {
  formatTimestamp,
  toPlainText,
  toSrt,
  toVtt,
} from '../../src/modules/transcription/transcript-formatters.js';

const segments = [
  { seq: 0, startMs: 0, endMs: 1_500, text: 'First line.' },
  { seq: 1, startMs: 3_723_045, endMs: 3_725_000, text: 'Much later.' },
];

describe('transcript formatters', () => {
  it('formats timestamps with hours, minutes, seconds and millis', () => {
    expect(formatTimestamp(3_723_045, ',')).toBe('01:02:03,045');
    expect(formatTimestamp(0, '.')).toBe('00:00:00.000');
    expect(formatTimestamp(-50, '.')).toBe('00:00:00.000');
  });

  it('renders SubRip (SRT)', () => {
    expect(toSrt(segments)).toBe(
      '1\n00:00:00,000 --> 00:00:01,500\nFirst line.\n\n2\n01:02:03,045 --> 01:02:05,000\nMuch later.\n',
    );
  });

  it('renders WebVTT with the required header', () => {
    const vtt = toVtt(segments);

    expect(vtt.startsWith('WEBVTT\n\n')).toBe(true);
    expect(vtt).toContain('00:00:00.000 --> 00:00:01.500\nFirst line.');
  });

  it('renders plain text, one segment per line', () => {
    expect(toPlainText(segments)).toBe('First line.\nMuch later.\n');
  });
});

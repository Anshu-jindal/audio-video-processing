import { describe, expect, it } from 'vitest';

import { sanitizeSegments } from '../../src/modules/transcription/segment-sanitizer.js';

describe('sanitizeSegments', () => {
  it('trims and collapses whitespace and applies the chunk offset', () => {
    const result = sanitizeSegments([{ startMs: 100, endMs: 900, text: '  Hello    world  ' }], {
      offsetMs: 60_000,
    });

    expect(result).toEqual([{ startMs: 60_100, endMs: 60_900, text: 'Hello world' }]);
  });

  it.each([
    '[BLANK_AUDIO]',
    '(music)',
    '(eerie music)',
    '[MUSIC PLAYING]',
    '[ Silence ]',
    '(Applause)',
    '*sigh*',
    '♪ ♪',
    '...',
    '   ',
  ])('drops non-speech annotation %j', (text) => {
    expect(sanitizeSegments([{ startMs: 0, endMs: 1000, text }], { offsetMs: 0 })).toEqual([]);
  });

  it('removes inline sound annotations but keeps the spoken words', () => {
    const result = sanitizeSegments(
      [{ startMs: 0, endMs: 1000, text: 'Well (laughs) that went well [applause] .' }],
      { offsetMs: 0 },
    );

    expect(result[0]?.text).toBe('Well that went well.');
  });

  it('drops consecutive duplicate lines (hallucination loops)', () => {
    const result = sanitizeSegments(
      [
        { startMs: 0, endMs: 1000, text: 'Thank you.' },
        { startMs: 1000, endMs: 2000, text: 'thank you' },
        { startMs: 2000, endMs: 3000, text: 'Goodbye.' },
      ],
      { offsetMs: 0 },
    );

    expect(result.map((segment) => segment.text)).toEqual(['Thank you.', 'Goodbye.']);
  });

  it('de-duplicates against the previous chunk boundary', () => {
    const result = sanitizeSegments([{ startMs: 0, endMs: 1000, text: 'Same line.' }], {
      offsetMs: 600_000,
      previousText: 'Same line.',
    });

    expect(result).toEqual([]);
  });

  it('clamps timestamps to the chunk end and repairs inverted ranges', () => {
    const result = sanitizeSegments(
      [
        { startMs: 9_000, endMs: 12_000, text: 'Overflows the chunk.' },
        { startMs: 500, endMs: 100, text: 'Inverted.' },
      ],
      { offsetMs: 0, chunkEndMs: 10_000 },
    );

    expect(result).toEqual([
      { startMs: 9_000, endMs: 10_000, text: 'Overflows the chunk.' },
      { startMs: 500, endMs: 500, text: 'Inverted.' },
    ]);
  });
});

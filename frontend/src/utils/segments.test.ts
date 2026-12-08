import { describe, expect, it } from 'vitest';

import { SEGMENTS } from '@/test/fixtures';
import { findActiveSegmentIndex, findMatchingSegments, splitByQuery } from './segments';

describe('findActiveSegmentIndex', () => {
  it.each([
    [0, 0],
    [3_599, 0],
    [3_600, 1],
    [10_000, 2],
    [15_600, 3],
    [99_000, 3], // after the last segment, the last one stays active
  ])('at %ims → segment %i', (timeMs, expected) => {
    expect(findActiveSegmentIndex(SEGMENTS, timeMs)).toBe(expected);
  });

  it('returns -1 before the first segment starts and for empty transcripts', () => {
    expect(
      findActiveSegmentIndex([{ id: 0, startMs: 2_000, endMs: 3_000, text: 'x' }], 1_000),
    ).toBe(-1);
    expect(findActiveSegmentIndex([], 5_000)).toBe(-1);
  });

  it('stays correct for very long transcripts', () => {
    const many = Array.from({ length: 50_000 }, (_, id) => ({
      id,
      startMs: id * 1000,
      endMs: id * 1000 + 900,
      text: '',
    }));

    expect(findActiveSegmentIndex(many, 31_415_926)).toBe(31_415);
  });
});

describe('findMatchingSegments', () => {
  it('matches case-insensitively and ignores blank queries', () => {
    expect(findMatchingSegments(SEGMENTS, 'DEMO')).toEqual([0, 3]);
    expect(findMatchingSegments(SEGMENTS, '   ')).toEqual([]);
  });
});

describe('splitByQuery', () => {
  it('splits text into highlighted and plain parts', () => {
    expect(splitByQuery('The fox and the Fox', 'fox')).toEqual([
      { text: 'The ', match: false },
      { text: 'fox', match: true },
      { text: ' and the ', match: false },
      { text: 'Fox', match: true },
    ]);
  });

  it('escapes regex characters in the query', () => {
    expect(splitByQuery('costs $5 (approx.)', '(approx.)')).toEqual([
      { text: 'costs $5 ', match: false },
      { text: '(approx.)', match: true },
    ]);
  });
});

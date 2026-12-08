import type { Segment } from '@/lib/api/types';

/**
 * Index of the segment being spoken at `timeMs`, or -1.
 *
 * Binary search over segments sorted by start time: O(log n), so it stays cheap even for
 * multi-hour transcripts while being called many times per second during playback.
 * In gaps between segments, the previous segment stays active (avoids flicker).
 */
export function findActiveSegmentIndex(segments: readonly Segment[], timeMs: number): number {
  let low = 0;
  let high = segments.length - 1;
  let candidate = -1;

  while (low <= high) {
    const mid = (low + high) >>> 1;

    if ((segments[mid] as Segment).startMs <= timeMs) {
      candidate = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return candidate;
}

/** Indices of segments whose text contains `query` (case-insensitive). */
export function findMatchingSegments(segments: readonly Segment[], query: string): number[] {
  const needle = query.trim().toLowerCase();

  if (!needle) return [];

  return segments.reduce<number[]>((matches, segment, index) => {
    if (segment.text.toLowerCase().includes(needle)) matches.push(index);
    return matches;
  }, []);
}

export interface TextPart {
  text: string;
  match: boolean;
}

/** Split text into parts, flagging occurrences of `query` for highlighting. */
export function splitByQuery(text: string, query: string): TextPart[] {
  const needle = query.trim();

  if (!needle) return [{ text, match: false }];

  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  return text
    .split(new RegExp(`(${escaped})`, 'gi'))
    .filter(Boolean)
    .map((part) => ({ text: part, match: part.toLowerCase() === needle.toLowerCase() }));
}

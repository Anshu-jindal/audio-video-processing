import type { RawSegment } from '../../infrastructure/ffmpeg/whisper-transcriber.js';
import type { NewSegment } from './transcription.types.js';

/**
 * Whisper describes non-speech audio with bracketed, parenthesised or starred annotations
 * — `[BLANK_AUDIO]`, `(eerie music)`, `[MUSIC PLAYING]`, `*sigh*` — and ♪ markers. It never
 * uses these for spoken words, so they are stripped wherever they appear. On noisy input
 * it can also loop on the same phrase; those repeats are dropped too.
 */
const SOUND_ANNOTATION_PATTERN = /\[[^\]]*\]|\([^)]*\)|\*[^*]+\*|[♪♫]+/g;

const ONLY_PUNCTUATION_PATTERN = /^[\s\p{P}\p{S}]*$/u;

export interface SanitizeOptions {
  /** Shift applied to every timestamp (start of the chunk in the full timeline). */
  offsetMs: number;
  /** Clamp timestamps so they never exceed the chunk end. */
  chunkEndMs?: number;
  /** Text of the previously stored segment, to drop duplicates across chunk boundaries. */
  previousText?: string | null;
}

export function sanitizeSegments(raw: RawSegment[], options: SanitizeOptions): NewSegment[] {
  const { offsetMs, chunkEndMs, previousText = null } = options;
  const result: NewSegment[] = [];
  let lastText = normalizeForComparison(previousText);

  for (const segment of raw) {
    const text = cleanText(segment.text);

    if (!text || ONLY_PUNCTUATION_PATTERN.test(text)) {
      continue;
    }

    const comparable = normalizeForComparison(text);

    // Consecutive identical lines are a classic whisper hallucination loop.
    if (comparable === lastText) {
      continue;
    }

    let startMs = Math.max(0, Math.round(segment.startMs)) + offsetMs;
    let endMs = Math.max(Math.round(segment.endMs), Math.round(segment.startMs)) + offsetMs;

    if (chunkEndMs !== undefined) {
      startMs = Math.min(startMs, chunkEndMs);
      endMs = Math.min(endMs, chunkEndMs);
    }

    result.push({ startMs, endMs, text });
    lastText = comparable;
  }

  return result;
}

function cleanText(text: string): string {
  return text
    .replace(SOUND_ANNOTATION_PATTERN, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?;:])/g, '$1')
    .trim();
}

function normalizeForComparison(text: string | null): string | null {
  return text
    ? text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
    : null;
}

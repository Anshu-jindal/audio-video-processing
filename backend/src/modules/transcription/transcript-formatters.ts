import type { TranscriptSegment } from './transcription.types.js';

/** `HH:MM:SS<sep>mmm` — SRT uses a comma, WebVTT a dot. */
export function formatTimestamp(totalMs: number, millisecondSeparator: ',' | '.'): string {
  const ms = Math.max(0, Math.round(totalMs));
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  const millis = ms % 1000;

  const pad = (value: number, length = 2) => String(value).padStart(length, '0');

  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}${millisecondSeparator}${pad(millis, 3)}`;
}

export function toSrt(segments: TranscriptSegment[]): string {
  return segments
    .map(
      (segment, index) =>
        `${index + 1}\n` +
        `${formatTimestamp(segment.startMs, ',')} --> ${formatTimestamp(segment.endMs, ',')}\n` +
        `${segment.text}\n`,
    )
    .join('\n');
}

export function toVtt(segments: TranscriptSegment[]): string {
  const cues = segments
    .map(
      (segment) =>
        `${formatTimestamp(segment.startMs, '.')} --> ${formatTimestamp(segment.endMs, '.')}\n` +
        `${segment.text}\n`,
    )
    .join('\n');

  return `WEBVTT\n\n${cues}`;
}

export function toPlainText(segments: TranscriptSegment[]): string {
  return `${segments.map((segment) => segment.text).join('\n')}\n`;
}

/** Current time as an ISO-8601 UTC string; the canonical timestamp format stored in SQLite. */
export const nowIso = (): string => new Date().toISOString();

/** ISO timestamp `ms` milliseconds from now. */
export const isoFromNow = (ms: number): string => new Date(Date.now() + ms).toISOString();

export const secondsToMs = (seconds: number): number => Math.round(seconds * 1000);

/** Parse an FFmpeg `HH:MM:SS.micro` timestamp into milliseconds. Returns null if malformed. */
export function parseFfmpegTimestamp(value: string): number | null {
  const match = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(value.trim());

  if (!match) {
    return null;
  }

  const [, hours, minutes, seconds] = match;

  return Math.round((Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)) * 1000);
}

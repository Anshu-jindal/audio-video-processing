/**
 * Upload allow-list. The extension is only a first, cheap gate — the authoritative check
 * is ffprobe, which decides whether the file is decodable and has an audio track.
 */
// prettier-ignore
export const SUPPORTED_AUDIO_EXTENSIONS = [
  'mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg', 'oga', 'opus', 'wma', 'aiff', 'aif', 'amr',
] as const;

// prettier-ignore
export const SUPPORTED_VIDEO_EXTENSIONS = [
  'mp4', 'm4v', 'mov', 'avi', 'mkv', 'webm', 'wmv', 'flv', 'mpeg', 'mpg', '3gp', 'ts',
] as const;

const SUPPORTED_EXTENSIONS = new Set<string>([
  ...SUPPORTED_AUDIO_EXTENSIONS,
  ...SUPPORTED_VIDEO_EXTENSIONS,
]);

const MIME_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  aac: 'audio/aac',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/opus',
  wma: 'audio/x-ms-wma',
  aiff: 'audio/aiff',
  aif: 'audio/aiff',
  amr: 'audio/amr',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  wmv: 'video/x-ms-wmv',
  flv: 'video/x-flv',
  mpeg: 'video/mpeg',
  mpg: 'video/mpeg',
  '3gp': 'video/3gpp',
  ts: 'video/mp2t',
};

/** Lower-cased extension without the dot; empty string when there is none. */
export function getExtension(fileName: string): string {
  const lastDot = fileName.lastIndexOf('.');

  return lastDot > 0 ? fileName.slice(lastDot + 1).toLowerCase() : '';
}

export function isSupportedExtension(extension: string): boolean {
  return SUPPORTED_EXTENSIONS.has(extension.toLowerCase());
}

export function mimeTypeFor(extension: string): string | null {
  return MIME_TYPES[extension.toLowerCase()] ?? null;
}

export const SUPPORTED_EXTENSIONS_LABEL = [...SUPPORTED_EXTENSIONS]
  .map((ext) => `.${ext}`)
  .join(', ');

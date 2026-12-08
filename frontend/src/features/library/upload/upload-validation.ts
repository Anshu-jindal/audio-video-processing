import { formatBytes } from '@/utils/format';

/** Fallback allow-list used until the server's /api/health limits have loaded. */
// prettier-ignore
export const DEFAULT_EXTENSIONS = [
  'mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg', 'oga', 'opus', 'wma', 'aiff', 'aif', 'amr',
  'mp4', 'm4v', 'mov', 'avi', 'mkv', 'webm', 'wmv', 'flv', 'mpeg', 'mpg', '3gp', 'ts',
];

export const DEFAULT_MAX_BYTES = 2 * 1024 ** 3;

export interface UploadLimits {
  extensions: string[];
  maxBytes: number;
}

export const fileExtension = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
};

/**
 * Client-side pre-flight check. Saves users from uploading gigabytes only to be rejected;
 * the server re-validates everything (and probes the actual content).
 */
export function validateFile(file: File, limits: UploadLimits): string | null {
  const extension = fileExtension(file.name);

  if (!limits.extensions.includes(extension)) {
    return `".${extension || '?'}" files aren't supported`;
  }

  if (file.size === 0) {
    return 'This file is empty';
  }

  if (file.size > limits.maxBytes) {
    return `File is larger than the ${formatBytes(limits.maxBytes, 0)} limit`;
  }

  return null;
}

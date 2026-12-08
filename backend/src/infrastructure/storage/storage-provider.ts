/**
 * Abstraction over where media binaries live.
 *
 * Today the only implementation is the local filesystem. The interface is shaped so an
 * S3 provider can be dropped in: `putFile` becomes a multipart upload, `getLocalPath`
 * downloads to a local cache (FFmpeg needs a seekable file), and streaming switches to
 * pre-signed URLs.
 */
export interface StorageProvider {
  /** Move a local file (e.g. a completed upload) into storage under `key`. Source is consumed. */
  moveIn(sourcePath: string, key: string): Promise<void>;

  /** Copy a local file into storage under `key`. Source is left untouched. */
  copyIn(sourcePath: string, key: string): Promise<void>;

  /** Absolute local path where the object can be read (and streamed with HTTP ranges). */
  getLocalPath(key: string): Promise<string>;

  /** Absolute local path a producer (e.g. FFmpeg) should write a new object to. */
  getWritablePath(key: string): Promise<string>;

  exists(key: string): Promise<boolean>;

  /** Delete every object whose key starts with `prefix`. */
  deletePrefix(prefix: string): Promise<void>;
}

/** Storage key conventions, centralised so that no caller builds paths by hand. */
export const StorageKeys = {
  mediaPrefix: (mediaId: string) => `${mediaId}/`,
  original: (mediaId: string, extension: string) => `${mediaId}/original.${extension}`,
  playback: (mediaId: string, extension: string) => `${mediaId}/playback.${extension}`,
} as const;

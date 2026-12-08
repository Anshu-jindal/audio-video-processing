import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import path from 'node:path';

import type { MediaProber } from '../../infrastructure/ffmpeg/media-prober.js';
import {
  StorageKeys,
  type StorageProvider,
} from '../../infrastructure/storage/storage-provider.js';
import { AppError } from '../../shared/errors/app-error.js';
import { ErrorCode } from '../../shared/errors/error-codes.js';
import { isPathInside, pathExists, removePath } from '../../shared/utils/fs.js';
import type { MediaRepository } from './media.repository.js';
import type { MediaFile, MediaListQuery, MediaSource, Page } from './media.types.js';
import {
  getExtension,
  isSupportedExtension,
  mimeTypeFor,
  SUPPORTED_EXTENSIONS_LABEL,
} from './supported-formats.js';

export interface IncomingFile {
  /** Where the file currently is on local disk. */
  path: string;
  originalName: string;
  sizeBytes: number;
}

export interface MediaServiceSettings {
  importDir: string;
}

export interface MediaContent {
  path: string;
  mimeType: string | null;
  fileName: string;
}

export class MediaService {
  constructor(
    private readonly repository: MediaRepository,
    private readonly storage: StorageProvider,
    private readonly prober: MediaProber,
    private readonly settings: MediaServiceSettings,
  ) {}

  /**
   * Register an uploaded file: validate it with ffprobe *before* accepting it, so corrupt
   * or audio-less files are rejected immediately with a clear error instead of failing
   * later in the background.
   */
  async ingestUpload(file: IncomingFile): Promise<MediaFile> {
    try {
      return await this.ingest(file, 'upload', (key) => this.storage.moveIn(file.path, key));
    } finally {
      // On success the file was moved; on failure this removes the rejected temp upload.
      await removePath(file.path);
    }
  }

  /**
   * Register a file that already exists on the server's filesystem (stand-in for "pull
   * from S3"). Restricted to IMPORT_DIR to prevent reading arbitrary files.
   */
  async importFromPath(relativePath: string): Promise<MediaFile> {
    const absolutePath = path.resolve(this.settings.importDir, relativePath);

    if (!isPathInside(this.settings.importDir, absolutePath)) {
      throw AppError.validation('Import path must be inside the configured import directory');
    }

    if (!(await pathExists(absolutePath))) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        `No file found at '${relativePath}' in the import directory`,
        {
          status: 404,
        },
      );
    }

    const info = await stat(absolutePath);

    if (!info.isFile()) {
      throw AppError.validation('Import path must point to a file');
    }

    const file: IncomingFile = {
      path: absolutePath,
      originalName: path.basename(absolutePath),
      sizeBytes: info.size,
    };

    return this.ingest(file, 'import', (key) => this.storage.copyIn(absolutePath, key));
  }

  list(query: MediaListQuery): Page<MediaFile> {
    return this.repository.list(query);
  }

  getById(id: string): MediaFile {
    const media = this.repository.findById(id);

    if (!media) {
      throw AppError.notFound('Media', id);
    }

    return media;
  }

  /** Resolve the file to stream: the browser-compatible rendition when one exists. */
  async getContent(id: string, variant: 'playback' | 'original'): Promise<MediaContent> {
    const media = this.getById(id);
    const usePlayback = variant === 'playback' && media.playbackKey !== null;
    const key = usePlayback ? (media.playbackKey as string) : media.storageKey;

    if (!(await this.storage.exists(key))) {
      throw new AppError(ErrorCode.NOT_FOUND, 'The media file is missing from storage', {
        status: 404,
      });
    }

    const extension = getExtension(key);

    return {
      path: await this.storage.getLocalPath(key),
      mimeType: mimeTypeFor(extension),
      fileName: usePlayback
        ? `${path.parse(media.originalName).name}.${extension}`
        : media.originalName,
    };
  }

  /** Delete the database record (cascading to jobs/transcripts) and all stored binaries. */
  async delete(id: string): Promise<void> {
    this.getById(id);
    this.repository.delete(id);
    await this.storage.deletePrefix(StorageKeys.mediaPrefix(id));
  }

  private async ingest(
    file: IncomingFile,
    source: MediaSource,
    persist: (key: string) => Promise<void>,
  ): Promise<MediaFile> {
    const extension = getExtension(file.originalName);

    if (!isSupportedExtension(extension)) {
      throw new AppError(
        ErrorCode.UNSUPPORTED_FORMAT,
        `Unsupported file type ".${extension || '?'}". Supported: ${SUPPORTED_EXTENSIONS_LABEL}`,
        { status: 415 },
      );
    }

    if (file.sizeBytes === 0) {
      throw new AppError(ErrorCode.MEDIA_CORRUPTED, 'The file is empty', { status: 422 });
    }

    const probe = await this.prober.probe(file.path);
    const id = randomUUID();
    const storageKey = StorageKeys.original(id, extension);

    await persist(storageKey);

    try {
      return this.repository.insert({
        id,
        originalName: file.originalName,
        source,
        storageKey,
        extension,
        mimeType: mimeTypeFor(extension),
        sizeBytes: file.sizeBytes,
        kind: probe.kind,
        containerFormat: probe.containerFormat,
        durationMs: probe.durationMs,
        bitRate: probe.bitRate,
        audioCodec: probe.audio.codec,
        audioSampleRate: probe.audio.sampleRate,
        audioChannels: probe.audio.channels,
        videoCodec: probe.video?.codec ?? null,
        videoWidth: probe.video?.width ?? null,
        videoHeight: probe.video?.height ?? null,
      });
    } catch (error) {
      // Don't leave an orphaned binary behind if the metadata write fails.
      await this.storage.deletePrefix(StorageKeys.mediaPrefix(id));
      throw error;
    }
  }
}

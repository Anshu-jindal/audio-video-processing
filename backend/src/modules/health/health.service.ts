import type { Database } from '../../db/database.js';
import type { MediaToolingStatus } from '../../infrastructure/ffmpeg/ffmpeg-health.js';
import {
  SUPPORTED_AUDIO_EXTENSIONS,
  SUPPORTED_VIDEO_EXTENSIONS,
} from '../media/supported-formats.js';
import type { JobQueue } from '../queue/job-queue.js';

const TOOLING_CACHE_TTL_MS = 30_000;

export interface HealthSettings {
  maxUploadBytes: number;
  syncMaxDurationMs: number;
  queueConcurrency: number;
}

export class HealthService {
  private toolingCache: { value: MediaToolingStatus; expiresAt: number } | null = null;

  constructor(
    private readonly db: Database,
    private readonly queue: JobQueue,
    private readonly checkTooling: () => Promise<MediaToolingStatus>,
    private readonly settings: HealthSettings,
  ) {}

  async getStatus() {
    const tooling = await this.getTooling();
    const database = this.checkDatabase();

    const transcriptionAvailable =
      tooling.ffmpeg.ok && tooling.ffprobe.ok && tooling.whisperFilter.ok && tooling.model.ok;

    return {
      status: database.ok && transcriptionAvailable ? 'ok' : 'degraded',
      capabilities: {
        upload: database.ok && tooling.ffprobe.ok,
        transcription: transcriptionAvailable,
      },
      checks: { database, ...tooling },
      queue: {
        running: this.queue.activeCount,
        concurrency: this.settings.queueConcurrency,
      },
      limits: {
        maxUploadBytes: this.settings.maxUploadBytes,
        syncMaxDurationMs: this.settings.syncMaxDurationMs,
        supportedExtensions: {
          audio: SUPPORTED_AUDIO_EXTENSIONS,
          video: SUPPORTED_VIDEO_EXTENSIONS,
        },
      },
    };
  }

  /** Spawning FFmpeg on every health poll is wasteful; results are cached briefly. */
  private async getTooling(): Promise<MediaToolingStatus> {
    if (this.toolingCache && this.toolingCache.expiresAt > Date.now()) {
      return this.toolingCache.value;
    }

    const value = await this.checkTooling();
    this.toolingCache = { value, expiresAt: Date.now() + TOOLING_CACHE_TTL_MS };

    return value;
  }

  private checkDatabase() {
    try {
      this.db.prepare('SELECT 1').get();
      return { ok: true, detail: 'connected' };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : 'unavailable' };
    }
  }
}

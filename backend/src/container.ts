import path from 'node:path';

import type { AppConfig } from './config/env.js';
import { openDatabase, type Database } from './db/database.js';
import { runMigrations } from './db/migrator.js';
import {
  FfmpegAudioExtractor,
  type AudioExtractor,
} from './infrastructure/ffmpeg/audio-extractor.js';
import {
  checkMediaTooling,
  type MediaToolingStatus,
} from './infrastructure/ffmpeg/ffmpeg-health.js';
import { FfprobeMediaProber, type MediaProber } from './infrastructure/ffmpeg/media-prober.js';
import {
  FfmpegPlaybackPreparer,
  type PlaybackPreparer,
} from './infrastructure/ffmpeg/playback-preparer.js';
import {
  FfmpegWhisperTranscriber,
  type Transcriber,
} from './infrastructure/ffmpeg/whisper-transcriber.js';
import { LocalStorageProvider } from './infrastructure/storage/local-storage-provider.js';
import type { StorageProvider } from './infrastructure/storage/storage-provider.js';
import { uploadTempDir } from './infrastructure/storage/temp-janitor.js';
import { createAuthMiddleware } from './http/middleware/authenticate.js';
import { AdminController } from './modules/admin/admin.controller.js';
import { AdminService } from './modules/admin/admin.service.js';
import { AuthController } from './modules/auth/auth.controller.js';
import { AuthService } from './modules/auth/auth.service.js';
import { LoginThrottle } from './modules/auth/login-throttle.js';
import { PasswordHasher } from './modules/auth/password-hasher.js';
import { SessionRepository } from './modules/auth/session.repository.js';
import { TokenService } from './modules/auth/token-service.js';
import { UserRepository } from './modules/auth/user.repository.js';
import { HealthService } from './modules/health/health.service.js';
import { SettingsRepository } from './modules/settings/settings.repository.js';
import { MediaController } from './modules/media/media.controller.js';
import { MediaRepository } from './modules/media/media.repository.js';
import { MediaService } from './modules/media/media.service.js';
import { JobQueue } from './modules/queue/job-queue.js';
import { JobRepository } from './modules/transcription/job.repository.js';
import { TranscriptionPipeline } from './modules/transcription/pipeline/transcription-pipeline.js';
import { TranscriptRepository } from './modules/transcription/transcript.repository.js';
import { TranscriptionController } from './modules/transcription/transcription.controller.js';
import { TranscriptionService } from './modules/transcription/transcription.service.js';
import type { Logger } from './shared/logger.js';

/** External-process adapters; tests replace these with in-memory fakes. */
export interface MediaAdapters {
  prober: MediaProber;
  audioExtractor: AudioExtractor;
  transcriber: Transcriber;
  playbackPreparer: PlaybackPreparer;
  checkTooling: () => Promise<MediaToolingStatus>;
}

export interface ContainerOverrides {
  adapters?: Partial<MediaAdapters>;
  storage?: StorageProvider;
  /** Tests use cheaper argon2 parameters to keep the suite fast. */
  passwordHasher?: PasswordHasher;
}

export type Container = ReturnType<typeof createContainer>;

function createDefaultAdapters(config: AppConfig): MediaAdapters {
  const { ffmpegPath, ffprobePath, processTimeoutMs } = config.ffmpeg;

  return {
    prober: new FfprobeMediaProber(ffprobePath),
    audioExtractor: new FfmpegAudioExtractor(ffmpegPath),
    transcriber: new FfmpegWhisperTranscriber({ ffmpegPath, ...config.transcription }),
    playbackPreparer: new FfmpegPlaybackPreparer(ffmpegPath, processTimeoutMs),
    checkTooling: () =>
      checkMediaTooling({ ffmpegPath, ffprobePath, modelPath: config.transcription.modelPath }),
  };
}

/**
 * Composition root: the only place that knows concrete implementations. Everything else
 * receives its collaborators through constructors, which keeps modules decoupled and
 * makes every layer testable in isolation.
 */
export function createContainer(
  config: AppConfig,
  logger: Logger,
  overrides: ContainerOverrides = {},
) {
  const db: Database = openDatabase(config.paths.database);
  runMigrations(db);

  const adapters: MediaAdapters = { ...createDefaultAdapters(config), ...overrides.adapters };
  const storage = overrides.storage ?? new LocalStorageProvider(config.paths.storage);
  const runInTransaction = <T>(work: () => T): T => db.transaction(work)();

  // Repositories
  const mediaRepository = new MediaRepository(db);
  const jobRepository = new JobRepository(db);
  const transcriptRepository = new TranscriptRepository(db);

  // Processing
  const pipeline = new TranscriptionPipeline({
    mediaRepository,
    jobRepository,
    transcriptRepository,
    storage,
    audioExtractor: adapters.audioExtractor,
    transcriber: adapters.transcriber,
    playbackPreparer: adapters.playbackPreparer,
    runInTransaction,
    logger: logger.child({ component: 'pipeline' }),
    settings: {
      tempDir: config.paths.temp,
      chunkSeconds: config.transcription.chunkSeconds,
      enhanceAudio: config.transcription.enhanceAudio,
      processTimeoutMs: config.ffmpeg.processTimeoutMs,
    },
  });

  const queue = new JobQueue(
    jobRepository,
    pipeline,
    {
      concurrency: config.queue.concurrency,
      pollIntervalMs: config.queue.pollIntervalMs,
      retryBaseDelayMs: config.queue.retryBaseDelayMs,
    },
    logger.child({ component: 'queue' }),
  );

  // Services
  const mediaService = new MediaService(mediaRepository, storage, adapters.prober, {
    importDir: config.paths.import,
  });

  const transcriptionService = new TranscriptionService(
    mediaService,
    jobRepository,
    transcriptRepository,
    queue,
    {
      maxAttempts: config.queue.maxAttempts,
      model: adapters.transcriber.modelName,
      language: adapters.transcriber.language,
      syncMaxDurationMs: config.sync.maxDurationMs,
      syncTimeoutMs: config.sync.timeoutMs,
    },
  );

  const healthService = new HealthService(db, queue, adapters.checkTooling, {
    maxUploadBytes: config.upload.maxBytes,
    syncMaxDurationMs: config.sync.maxDurationMs,
    queueConcurrency: config.queue.concurrency,
  });

  // Authentication & administration
  const userRepository = new UserRepository(db);
  const sessionRepository = new SessionRepository(db);
  const settingsRepository = new SettingsRepository(db);

  const authService = new AuthService(
    db,
    userRepository,
    sessionRepository,
    settingsRepository,
    overrides.passwordHasher ?? new PasswordHasher(),
    new TokenService({
      secret: config.auth.jwtSecret,
      issuer: config.auth.issuer,
      accessTokenTtlSeconds: config.auth.accessTokenTtlSeconds,
      mediaTokenTtlSeconds: config.auth.mediaTokenTtlSeconds,
    }),
    new LoginThrottle(db, {
      maxFailures: config.auth.loginMaxFailures,
      lockoutMs: config.auth.loginLockoutMs,
    }),
    {
      refreshIdleTtlMs: config.auth.refreshIdleTtlMs,
      refreshAbsoluteTtlMs: config.auth.refreshAbsoluteTtlMs,
    },
    logger.child({ component: 'auth' }),
  );

  const adminService = new AdminService(
    db,
    userRepository,
    sessionRepository,
    settingsRepository,
    logger.child({ component: 'admin' }),
  );

  return {
    config,
    logger,
    db,
    queue,
    repositories: {
      media: mediaRepository,
      jobs: jobRepository,
      transcripts: transcriptRepository,
      users: userRepository,
      sessions: sessionRepository,
    },
    services: {
      media: mediaService,
      transcription: transcriptionService,
      health: healthService,
      auth: authService,
      admin: adminService,
    },
    authMiddleware: createAuthMiddleware(authService),
    controllers: {
      media: new MediaController(
        mediaService,
        transcriptionService,
        jobRepository,
        userRepository,
        authService,
      ),
      transcription: new TranscriptionController(transcriptionService),
      auth: new AuthController(authService, settingsRepository, config.auth.cookieSecure),
      admin: new AdminController(adminService),
    },
    uploadTempDir: uploadTempDir(config.paths.temp),
    importDir: path.resolve(config.paths.import),

    async dispose(): Promise<void> {
      await queue.stop();
      db.close();
    },
  };
}

import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cpus } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

/**
 * Root of the backend package. Both `src/config` and `dist/config` sit two levels
 * below it, so relative paths in configuration resolve the same in dev and prod.
 */
export const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const booleanString = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'])
  .transform((value) => ['true', '1', 'yes'].includes(value));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),

  DATABASE_PATH: z.string().default('./data/verbatim.db'),
  STORAGE_DIR: z.string().default('./storage/media'),
  TEMP_DIR: z.string().default('./storage/tmp'),
  IMPORT_DIR: z.string().default('./storage/inbox'),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(2048),

  FFMPEG_PATH: z.string().default('ffmpeg'),
  FFPROBE_PATH: z.string().default('ffprobe'),

  WHISPER_MODEL_PATH: z.string().default('./models/ggml-small.en.bin'),
  WHISPER_VAD_MODEL_PATH: z.string().optional(),
  WHISPER_LANGUAGE: z.string().min(2).default('en'),
  WHISPER_WINDOW_SECONDS: z.coerce.number().min(3).max(30).default(20),
  WHISPER_USE_GPU: booleanString.default(false),
  AUDIO_ENHANCE: booleanString.default(true),

  QUEUE_CONCURRENCY: z.coerce.number().int().min(1).max(Math.max(1, cpus().length)).default(1),
  QUEUE_POLL_INTERVAL_MS: z.coerce.number().int().min(100).default(2000),
  JOB_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  JOB_RETRY_BASE_DELAY_MS: z.coerce.number().int().min(0).default(5000),
  CHUNK_SECONDS: z.coerce.number().int().min(30).default(120),
  PROCESS_TIMEOUT_MINUTES: z.coerce.number().positive().default(120),

  SYNC_MAX_DURATION_SECONDS: z.coerce.number().positive().default(300),
  SYNC_TIMEOUT_SECONDS: z.coerce.number().positive().default(600),

  JWT_SECRET: z.string().optional(),
  JWT_ISSUER: z.string().min(1).default('verbatim'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  MEDIA_TOKEN_TTL_SECONDS: z.coerce.number().int().min(300).max(86_400).default(21_600),
  REFRESH_IDLE_TTL_DAYS: z.coerce.number().positive().max(90).default(7),
  REFRESH_ABSOLUTE_TTL_DAYS: z.coerce.number().positive().max(365).default(30),
  COOKIE_SECURE: booleanString.optional(),
  LOGIN_MAX_FAILURES: z.coerce.number().int().min(3).max(50).default(5),
  LOGIN_LOCKOUT_MINUTES: z.coerce
    .number()
    .positive()
    .max(24 * 60)
    .default(15),
  RATE_LIMIT_ENABLED: booleanString.default(true),
});

/** HS256 keys must be at least as long as the hash output (RFC 7518 §3.2). */
const MIN_SECRET_LENGTH = 32;

export type RawEnv = z.infer<typeof envSchema>;

export interface AppConfig {
  env: RawEnv['NODE_ENV'];
  port: number;
  logLevel: RawEnv['LOG_LEVEL'];
  corsOrigins: string[];
  paths: {
    database: string;
    storage: string;
    temp: string;
    import: string;
  };
  upload: {
    maxBytes: number;
  };
  ffmpeg: {
    ffmpegPath: string;
    ffprobePath: string;
    processTimeoutMs: number;
  };
  transcription: {
    modelPath: string;
    vadModelPath: string | null;
    language: string;
    windowSeconds: number;
    useGpu: boolean;
    enhanceAudio: boolean;
    chunkSeconds: number;
  };
  queue: {
    concurrency: number;
    pollIntervalMs: number;
    maxAttempts: number;
    retryBaseDelayMs: number;
  };
  sync: {
    maxDurationMs: number;
    timeoutMs: number;
  };
  auth: {
    jwtSecret: Uint8Array;
    /** True when no JWT_SECRET was configured and a random per-process key is in use. */
    ephemeralSecret: boolean;
    issuer: string;
    accessTokenTtlSeconds: number;
    mediaTokenTtlSeconds: number;
    refreshIdleTtlMs: number;
    refreshAbsoluteTtlMs: number;
    cookieSecure: boolean;
    loginMaxFailures: number;
    loginLockoutMs: number;
    rateLimitEnabled: boolean;
  };
}

/**
 * Production refuses to start without a strong secret. Development and tests fall back to a
 * random per-process key: access tokens then die on restart, but refresh tokens are opaque
 * values stored in the database, so clients silently obtain a new access token.
 */
function resolveJwtSecret(env: RawEnv): { key: Uint8Array; ephemeral: boolean } {
  if (env.JWT_SECRET) {
    if (env.JWT_SECRET.length < MIN_SECRET_LENGTH) {
      throw new Error(`JWT_SECRET must be at least ${MIN_SECRET_LENGTH} characters long`);
    }

    return { key: new TextEncoder().encode(env.JWT_SECRET), ephemeral: false };
  }

  if (env.NODE_ENV === 'production') {
    throw new Error(
      'JWT_SECRET is required in production. Generate one with: ' +
        `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`,
    );
  }

  return { key: randomBytes(48), ephemeral: true };
}

const resolveFromRoot = (value: string): string => path.resolve(BACKEND_ROOT, value);

/** Resolve a binary path only when it looks like a path; bare names are looked up on PATH. */
const resolveBinary = (value: string): string =>
  value.includes('/') || value.includes('\\') ? resolveFromRoot(value) : value;

export function buildConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(source);

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  • ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');

    throw new Error(`Invalid environment configuration:\n${issues}`);
  }

  const env = parsed.data;
  const secret = resolveJwtSecret(env);
  const dayMs = 24 * 60 * 60 * 1000;

  if (env.REFRESH_ABSOLUTE_TTL_DAYS < env.REFRESH_IDLE_TTL_DAYS) {
    throw new Error('REFRESH_ABSOLUTE_TTL_DAYS must be >= REFRESH_IDLE_TTL_DAYS');
  }

  return {
    env: env.NODE_ENV,
    port: env.PORT,
    logLevel: env.LOG_LEVEL,
    corsOrigins: env.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    paths: {
      database: env.DATABASE_PATH === ':memory:' ? ':memory:' : resolveFromRoot(env.DATABASE_PATH),
      storage: resolveFromRoot(env.STORAGE_DIR),
      temp: resolveFromRoot(env.TEMP_DIR),
      import: resolveFromRoot(env.IMPORT_DIR),
    },
    upload: {
      maxBytes: Math.floor(env.MAX_UPLOAD_MB * 1024 * 1024),
    },
    ffmpeg: {
      ffmpegPath: resolveBinary(env.FFMPEG_PATH),
      ffprobePath: resolveBinary(env.FFPROBE_PATH),
      processTimeoutMs: env.PROCESS_TIMEOUT_MINUTES * 60_000,
    },
    transcription: {
      modelPath: resolveFromRoot(env.WHISPER_MODEL_PATH),
      vadModelPath: env.WHISPER_VAD_MODEL_PATH ? resolveFromRoot(env.WHISPER_VAD_MODEL_PATH) : null,
      language: env.WHISPER_LANGUAGE,
      windowSeconds: env.WHISPER_WINDOW_SECONDS,
      useGpu: env.WHISPER_USE_GPU,
      enhanceAudio: env.AUDIO_ENHANCE,
      chunkSeconds: env.CHUNK_SECONDS,
    },
    queue: {
      concurrency: env.QUEUE_CONCURRENCY,
      pollIntervalMs: env.QUEUE_POLL_INTERVAL_MS,
      maxAttempts: env.JOB_MAX_ATTEMPTS,
      retryBaseDelayMs: env.JOB_RETRY_BASE_DELAY_MS,
    },
    sync: {
      maxDurationMs: env.SYNC_MAX_DURATION_SECONDS * 1000,
      timeoutMs: env.SYNC_TIMEOUT_SECONDS * 1000,
    },
    auth: {
      jwtSecret: secret.key,
      ephemeralSecret: secret.ephemeral,
      issuer: env.JWT_ISSUER,
      accessTokenTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
      mediaTokenTtlSeconds: env.MEDIA_TOKEN_TTL_SECONDS,
      refreshIdleTtlMs: env.REFRESH_IDLE_TTL_DAYS * dayMs,
      refreshAbsoluteTtlMs: env.REFRESH_ABSOLUTE_TTL_DAYS * dayMs,
      // Secure cookies are never sent over plain http://localhost, so default to prod only.
      cookieSecure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
      loginMaxFailures: env.LOGIN_MAX_FAILURES,
      loginLockoutMs: env.LOGIN_LOCKOUT_MINUTES * 60_000,
      rateLimitEnabled: env.RATE_LIMIT_ENABLED,
    },
  };
}

/** Load `backend/.env` (if present) into `process.env` without overriding existing values. */
export function loadEnvFile(): void {
  const envFile = path.join(BACKEND_ROOT, '.env');

  if (existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }
}

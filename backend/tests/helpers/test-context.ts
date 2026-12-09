import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { Express } from 'express';

import { createApp } from '../../src/app.js';
import { buildConfig } from '../../src/config/env.js';
import { createContainer, type Container } from '../../src/container.js';
import type { AuthContext, User } from '../../src/modules/auth/auth.types.js';
import { PasswordHasher } from '../../src/modules/auth/password-hasher.js';
import { createLogger } from '../../src/shared/logger.js';
import { removePath } from '../../src/shared/utils/fs.js';
import {
  FakeAudioExtractor,
  FakePlaybackPreparer,
  FakeProber,
  FakeTranscriber,
  healthyTooling,
} from './fakes.js';

export const TEST_PASSWORD = 'correct horse battery staple';

export interface TestUser {
  user: User;
  auth: AuthContext;
  accessToken: string;
  refreshToken: string;
  /** `Authorization` header value. */
  bearer: string;
}

export interface TestContext {
  app: Express;
  container: Container;
  rootDir: string;
  fakes: {
    prober: FakeProber;
    extractor: FakeAudioExtractor;
    transcriber: FakeTranscriber;
    playback: FakePlaybackPreparer;
  };
  /** Register a user through the real AuthService. The first one created is the admin. */
  createUser(overrides?: { name?: string; email?: string; password?: string }): Promise<TestUser>;
  dispose(): Promise<void>;
}

/** Real argon2id, but with minimal cost so hundreds of test sign-ups stay fast. */
const FAST_HASHER = new PasswordHasher({ memory: 256, passes: 1, parallelism: 1 });

let userSequence = 0;

/**
 * A fully wired application backed by an in-memory SQLite database, a throwaway storage
 * directory, and fake FFmpeg adapters — fast, deterministic and hermetic.
 */
export function createTestContext(env: Record<string, string> = {}): TestContext {
  const rootDir = mkdtempSync(path.join(tmpdir(), 'verbatim-test-'));

  const config = buildConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_PATH: ':memory:',
    STORAGE_DIR: path.join(rootDir, 'media'),
    TEMP_DIR: path.join(rootDir, 'tmp'),
    IMPORT_DIR: path.join(rootDir, 'inbox'),
    QUEUE_POLL_INTERVAL_MS: '100',
    JOB_RETRY_BASE_DELAY_MS: '0',
    JWT_SECRET: 'test-secret-that-is-long-enough-for-hs256-signing',
    RATE_LIMIT_ENABLED: 'false',
    ...env,
  });

  const fakes = {
    prober: new FakeProber(),
    extractor: new FakeAudioExtractor(),
    transcriber: new FakeTranscriber(),
    playback: new FakePlaybackPreparer(),
  };

  const container = createContainer(config, createLogger(config), {
    adapters: {
      prober: fakes.prober,
      audioExtractor: fakes.extractor,
      transcriber: fakes.transcriber,
      playbackPreparer: fakes.playback,
      checkTooling: healthyTooling,
    },
    passwordHasher: FAST_HASHER,
  });

  const createUser: TestContext['createUser'] = async (overrides = {}) => {
    userSequence += 1;
    const issued = await container.services.auth.register(
      {
        name: overrides.name ?? `User ${userSequence}`,
        email: overrides.email ?? `user${userSequence}@example.com`,
        password: overrides.password ?? TEST_PASSWORD,
      },
      { userAgent: 'vitest', ipAddress: '127.0.0.1' },
    );
    const auth = await container.services.auth.authenticate(issued.accessToken);

    return {
      user: issued.user,
      auth,
      accessToken: issued.accessToken,
      refreshToken: issued.refreshToken,
      bearer: `Bearer ${issued.accessToken}`,
    };
  };

  return {
    app: createApp(container),
    container,
    rootDir,
    fakes,
    createUser,
    async dispose() {
      await container.dispose();
      await removePath(rootDir);
    },
  };
}

/** Poll until `predicate` returns a truthy value (or time out). */
export async function waitFor<T>(
  predicate: () => T | Promise<T>,
  timeoutMs = 5_000,
  intervalMs = 20,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;

  for (;;) {
    const value = await predicate();
    if (value) return value;

    if (Date.now() > deadline) {
      throw new Error('waitFor: condition not met in time');
    }

    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

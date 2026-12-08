import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { Express } from 'express';

import { createApp } from '../../src/app.js';
import { buildConfig } from '../../src/config/env.js';
import { createContainer, type Container } from '../../src/container.js';
import { createLogger } from '../../src/shared/logger.js';
import { removePath } from '../../src/shared/utils/fs.js';
import {
  FakeAudioExtractor,
  FakePlaybackPreparer,
  FakeProber,
  FakeTranscriber,
  healthyTooling,
} from './fakes.js';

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
  dispose(): Promise<void>;
}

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
  });

  return {
    app: createApp(container),
    container,
    rootDir,
    fakes,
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

import { createApp } from './app.js';
import { buildConfig, loadEnvFile } from './config/env.js';
import { createContainer } from './container.js';
import { sweepTempFiles } from './infrastructure/storage/temp-janitor.js';
import { createLogger } from './shared/logger.js';
import { ensureDir } from './shared/utils/fs.js';

const SHUTDOWN_GRACE_MS = 10_000;

async function main(): Promise<void> {
  loadEnvFile();

  const config = buildConfig();
  const logger = createLogger(config);
  const container = createContainer(config, logger);

  // The database directory is created by openDatabase(); these are the file-storage roots.
  await Promise.all([config.paths.storage, config.paths.temp, config.paths.import].map(ensureDir));

  const swept = await sweepTempFiles(
    config.paths.temp,
    container.repositories.jobs.listActiveIds(),
  );
  logger.info(swept, 'Temporary files swept');

  const health = await container.services.health.getStatus();
  if (health.status !== 'ok') {
    logger.warn(
      { checks: health.checks },
      'Starting in degraded mode — transcription may be unavailable',
    );
  }

  const app = createApp(container);
  container.queue.start();

  const server = app.listen(config.port, () => {
    logger.info(`API listening on http://localhost:${config.port}`);
  });

  // Uploads of multi-GB files can take a while; don't cut them off.
  server.requestTimeout = 0;

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'Shutting down');

    const forceExit = setTimeout(() => process.exit(1), SHUTDOWN_GRACE_MS);
    forceExit.unref();

    server.close(async () => {
      await container.dispose();
      process.exit(0);
    });

    server.closeIdleConnections();
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error: unknown) => {
  console.error('Fatal startup error:', error);
  process.exit(1);
});

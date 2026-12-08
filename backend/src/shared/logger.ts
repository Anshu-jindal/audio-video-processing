import { pino, type Logger } from 'pino';

import type { AppConfig } from '../config/env.js';

export type { Logger };

export function createLogger(config: Pick<AppConfig, 'env' | 'logLevel'>): Logger {
  const usePrettyOutput = config.env === 'development';

  return pino({
    level: config.logLevel,
    base: undefined,
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: ['req.headers.authorization', 'req.headers.cookie'],
    ...(usePrettyOutput && {
      transport: {
        target: 'pino-pretty',
        options: { colorize: true, translateTime: 'HH:MM:ss.l', ignore: 'pid,hostname' },
      },
    }),
  });
}

import { EventEmitter } from 'node:events';

import { AppError, isAppError } from '../../shared/errors/app-error.js';
import { ErrorCode } from '../../shared/errors/error-codes.js';
import type { Logger } from '../../shared/logger.js';
import { isoFromNow } from '../../shared/utils/time.js';
import type { JobRepository } from '../transcription/job.repository.js';
import type { JobStatus, TranscriptionJob } from '../transcription/transcription.types.js';
import { computeRetryDelayMs } from './retry-policy.js';

/** Whatever actually does the work; the queue is agnostic of transcription details. */
export interface JobProcessor {
  run(job: TranscriptionJob, signal: AbortSignal): Promise<void>;
  cleanup(jobId: string): Promise<void>;
}

export interface JobQueueOptions {
  concurrency: number;
  pollIntervalMs: number;
  retryBaseDelayMs: number;
}

export interface JobSettledEvent {
  jobId: string;
  status: Extract<JobStatus, 'completed' | 'failed' | 'cancelled'>;
}

type AbortReason = 'cancelled' | 'shutdown';

interface QueueEvents {
  settled: [JobSettledEvent];
}

/**
 * Durable, database-backed job queue with a bounded worker pool.
 *
 *  • Durable      – jobs live in SQL, so nothing is lost on restart.
 *  • Bounded      – at most `concurrency` jobs run at once (transcription is CPU-heavy).
 *  • Resilient    – retryable failures are re-queued with exponential backoff.
 *  • Recoverable  – jobs interrupted by a crash are re-queued on startup and resume
 *                   from their last chunk checkpoint.
 *  • Cancellable  – running FFmpeg processes are killed via AbortController.
 *
 * Production path: swap the polling for BullMQ/Redis or SQS while keeping `JobProcessor`.
 */
export class JobQueue extends EventEmitter<QueueEvents> {
  private readonly running = new Map<string, AbortController>();
  private pollTimer: NodeJS.Timeout | null = null;
  private started = false;

  constructor(
    private readonly jobs: JobRepository,
    private readonly processor: JobProcessor,
    private readonly options: JobQueueOptions,
    private readonly logger: Logger,
  ) {
    super();
  }

  get activeCount(): number {
    return this.running.size;
  }

  start(): void {
    if (this.started) return;

    this.started = true;

    const recovered = this.jobs.requeueInterrupted();
    if (recovered > 0) {
      this.logger.warn({ recovered }, 'Re-queued jobs interrupted by a previous shutdown');
    }

    this.logger.info({ concurrency: this.options.concurrency }, 'Job queue started');
    this.schedulePoll(0);
  }

  /** Stop taking work and abort in-flight jobs; they are resumed on next start. */
  async stop(): Promise<void> {
    this.started = false;

    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }

    for (const controller of this.running.values()) {
      controller.abort('shutdown' satisfies AbortReason);
    }
  }

  /** Wake the dispatcher immediately (called after enqueueing). */
  notify(): void {
    if (this.started) this.schedulePoll(0);
  }

  /** Cancel a queued or running job. Returns false if it was already finished. */
  cancel(jobId: string): boolean {
    const job = this.jobs.findById(jobId);

    if (!job || (job.status !== 'queued' && job.status !== 'processing')) {
      return false;
    }

    this.jobs.markCancelled(jobId);
    this.running.get(jobId)?.abort('cancelled' satisfies AbortReason);

    if (job.status === 'queued') {
      void this.processor.cleanup(jobId);
      this.emit('settled', { jobId, status: 'cancelled' });
    }

    return true;
  }

  /** Resolve once the job reaches a terminal state (used by synchronous transcription). */
  waitForSettlement(jobId: string, timeoutMs: number): Promise<JobSettledEvent> {
    return new Promise((resolve, reject) => {
      const listener = (event: JobSettledEvent) => {
        if (event.jobId !== jobId) return;
        clearTimeout(timer);
        this.off('settled', listener);
        resolve(event);
      };

      const timer = setTimeout(() => {
        this.off('settled', listener);
        reject(
          new AppError(
            ErrorCode.SYNC_TIMEOUT,
            'Transcription is still running; poll the job for its result',
            {
              status: 504,
              details: { jobId },
            },
          ),
        );
      }, timeoutMs);

      this.on('settled', listener);
    });
  }

  private schedulePoll(delayMs: number): void {
    if (this.pollTimer) clearTimeout(this.pollTimer);

    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      this.dispatch();
    }, delayMs);
  }

  /** Fill free worker slots with runnable jobs, then poll again later (for backoff timers). */
  private dispatch(): void {
    if (!this.started) return;

    try {
      while (this.running.size < this.options.concurrency) {
        const job = this.jobs.claimNext();
        if (!job) break;

        void this.execute(job);
      }
    } catch (error) {
      this.logger.error({ err: error }, 'Failed to claim next job');
    }

    this.schedulePoll(this.options.pollIntervalMs);
  }

  private async execute(job: TranscriptionJob): Promise<void> {
    const controller = new AbortController();
    const log = this.logger.child({ jobId: job.id, attempt: job.attempts });

    this.running.set(job.id, controller);
    log.info('Job started');

    try {
      await this.processor.run(job, controller.signal);

      // The job may have been cancelled in the instant between finishing and committing.
      const finalStatus =
        this.jobs.findById(job.id)?.status === 'completed' ? 'completed' : 'cancelled';
      await this.settle(job.id, finalStatus);
    } catch (error) {
      await this.handleFailure(job, error, controller.signal, log);
    } finally {
      this.running.delete(job.id);
      this.notify();
    }
  }

  private async handleFailure(
    job: TranscriptionJob,
    error: unknown,
    signal: AbortSignal,
    log: Logger,
  ): Promise<void> {
    const abortReason = signal.aborted ? (signal.reason as AbortReason) : null;

    if (abortReason === 'shutdown') {
      log.info('Job interrupted by shutdown; it will resume on next start');
      return;
    }

    if (abortReason === 'cancelled') {
      log.info('Job cancelled');
      await this.settle(job.id, 'cancelled');
      return;
    }

    const appError = toAppError(error);
    const canRetry = appError.retryable && job.attempts < job.maxAttempts;

    if (canRetry) {
      const delayMs = computeRetryDelayMs(job.attempts, this.options.retryBaseDelayMs);
      this.jobs.scheduleRetry(job.id, isoFromNow(delayMs), appError.code, appError.message);
      log.warn({ err: error, retryInMs: delayMs }, 'Job failed; retry scheduled');
      return;
    }

    this.jobs.markFailed(job.id, appError.code, appError.message);
    log.error({ err: error }, 'Job failed permanently');
    await this.settle(job.id, 'failed');
  }

  private async settle(jobId: string, status: JobSettledEvent['status']): Promise<void> {
    await this.processor.cleanup(jobId).catch((error: unknown) => {
      this.logger.warn({ err: error, jobId }, 'Failed to clean up job workspace');
    });

    this.emit('settled', { jobId, status });
  }
}

/** Unknown errors are treated as transient: worth a retry, but never leak internals to clients. */
function toAppError(error: unknown): AppError {
  if (isAppError(error)) {
    return error;
  }

  return new AppError(
    ErrorCode.TRANSCRIPTION_FAILED,
    'Unexpected error while processing the file',
    {
      retryable: true,
      cause: error,
    },
  );
}

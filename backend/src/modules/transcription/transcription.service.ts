import { randomUUID } from 'node:crypto';
import path from 'node:path';

import { AppError } from '../../shared/errors/app-error.js';
import { ErrorCode } from '../../shared/errors/error-codes.js';
import type { AuthContext } from '../auth/auth.types.js';
import type { MediaService } from '../media/media.service.js';
import type { JobQueue } from '../queue/job-queue.js';
import type { JobRepository } from './job.repository.js';
import type { SegmentRange, TranscriptRepository } from './transcript.repository.js';
import { toPlainText, toSrt, toVtt } from './transcript-formatters.js';
import type {
  Transcript,
  TranscriptFormat,
  TranscriptionJob,
  TranscriptSegment,
} from './transcription.types.js';

export interface TranscriptionSettings {
  maxAttempts: number;
  model: string;
  language: string;
  syncMaxDurationMs: number;
  syncTimeoutMs: number;
}

export interface TranscriptView {
  transcript: Transcript;
  job: TranscriptionJob;
  segments: TranscriptSegment[];
  isPartial: boolean;
}

export interface TranscriptExport {
  content: string;
  contentType: string;
  fileName: string;
}

const EXPORT_CONTENT_TYPES: Record<Exclude<TranscriptFormat, 'json'>, string> = {
  srt: 'application/x-subrip; charset=utf-8',
  vtt: 'text/vtt; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
};

/** How long a media delete waits for a running FFmpeg process to exit after cancellation. */
const CANCEL_SETTLE_TIMEOUT_MS = 15_000;

/**
 * Every public method takes the acting user. Jobs and transcripts have no owner of their
 * own: access is always decided by the media file they belong to, via MediaService.getById.
 */
export class TranscriptionService {
  constructor(
    private readonly mediaService: MediaService,
    private readonly jobs: JobRepository,
    private readonly transcripts: TranscriptRepository,
    private readonly queue: JobQueue,
    private readonly settings: TranscriptionSettings,
  ) {}

  /** Enqueue an asynchronous transcription job. */
  requestTranscription(actor: AuthContext, mediaId: string): TranscriptionJob {
    this.mediaService.getById(actor, mediaId);

    const active = this.jobs.findActiveByMedia(mediaId);

    if (active) {
      throw AppError.conflict('This file is already being transcribed', { jobId: active.id });
    }

    const job = this.jobs.create({
      id: randomUUID(),
      mediaId,
      maxAttempts: this.settings.maxAttempts,
      model: this.settings.model,
      language: this.settings.language,
    });

    this.queue.notify();

    return job;
  }

  /**
   * Synchronous mode: enqueue and block until the job settles. Only offered for short
   * media — long files must use the async flow so HTTP requests don't hang for hours.
   */
  async transcribeSync(actor: AuthContext, mediaId: string): Promise<TranscriptView> {
    const media = this.mediaService.getById(actor, mediaId);

    if (media.durationMs === null || media.durationMs > this.settings.syncMaxDurationMs) {
      throw new AppError(
        ErrorCode.MEDIA_TOO_LONG_FOR_SYNC,
        `Synchronous transcription is limited to ${this.settings.syncMaxDurationMs / 1000}s of media. Use async mode`,
        { status: 422 },
      );
    }

    const job = this.requestTranscription(actor, mediaId);
    const outcome = await this.queue.waitForSettlement(job.id, this.settings.syncTimeoutMs);

    if (outcome.status !== 'completed') {
      const settled = this.jobs.findById(job.id);

      throw new AppError(
        ErrorCode.TRANSCRIPTION_FAILED,
        settled?.errorMessage ?? `Transcription ${outcome.status}`,
        { status: 422, details: { jobId: job.id, errorCode: settled?.errorCode } },
      );
    }

    return this.getTranscript(actor, mediaId);
  }

  getJob(actor: AuthContext, jobId: string): TranscriptionJob {
    const job = this.jobs.findById(jobId);

    if (!job || !this.canAccessMediaOf(actor, job)) {
      throw AppError.notFound('Job', jobId);
    }

    return job;
  }

  listJobs(actor: AuthContext, mediaId: string): TranscriptionJob[] {
    this.mediaService.getById(actor, mediaId);

    return this.jobs.listByMedia(mediaId);
  }

  cancelJob(actor: AuthContext, jobId: string): TranscriptionJob {
    this.getJob(actor, jobId);

    if (!this.queue.cancel(jobId)) {
      throw AppError.conflict('Only queued or processing jobs can be cancelled');
    }

    return this.getJob(actor, jobId);
  }

  /** Stop any in-flight work for a media file (before deleting it). Caller has checked access. */
  async cancelActiveForMedia(mediaId: string): Promise<void> {
    const active = this.jobs.findActiveByMedia(mediaId);

    if (!active) {
      return;
    }

    const settled = this.queue
      .waitForSettlement(active.id, CANCEL_SETTLE_TIMEOUT_MS)
      .catch(() => undefined);

    if (this.queue.cancel(active.id)) {
      await settled;
    }
  }

  getTranscript(actor: AuthContext, mediaId: string, range: SegmentRange = {}): TranscriptView {
    this.mediaService.getById(actor, mediaId);

    const transcript = this.transcripts.findCurrentForMedia(mediaId);

    if (!transcript) {
      throw new AppError(ErrorCode.NOT_FOUND, 'No transcript is available for this file yet', {
        status: 404,
      });
    }

    const job = this.jobs.findById(transcript.jobId) as TranscriptionJob;

    return {
      transcript,
      job,
      segments: this.transcripts.listSegments(transcript.id, range),
      isPartial: job.status !== 'completed',
    };
  }

  exportTranscript(
    actor: AuthContext,
    mediaId: string,
    format: Exclude<TranscriptFormat, 'json'>,
  ): TranscriptExport {
    const media = this.mediaService.getById(actor, mediaId);
    const { segments } = this.getTranscript(actor, mediaId);
    const baseName = path.parse(media.originalName).name;

    const renderers = { srt: toSrt, vtt: toVtt, txt: toPlainText } as const;

    return {
      content: renderers[format](segments),
      contentType: EXPORT_CONTENT_TYPES[format],
      fileName: `${baseName}.${format}`,
    };
  }

  private canAccessMediaOf(actor: AuthContext, job: TranscriptionJob): boolean {
    try {
      this.mediaService.getById(actor, job.mediaId);
      return true;
    } catch {
      return false;
    }
  }
}

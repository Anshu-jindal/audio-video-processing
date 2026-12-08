import { randomUUID } from 'node:crypto';

import type { AudioChunk, AudioExtractor } from '../../../infrastructure/ffmpeg/audio-extractor.js';
import type { PlaybackPreparer } from '../../../infrastructure/ffmpeg/playback-preparer.js';
import type { Transcriber } from '../../../infrastructure/ffmpeg/whisper-transcriber.js';
import {
  StorageKeys,
  type StorageProvider,
} from '../../../infrastructure/storage/storage-provider.js';
import { AppError, isAppError } from '../../../shared/errors/app-error.js';
import { ErrorCode } from '../../../shared/errors/error-codes.js';
import type { Logger } from '../../../shared/logger.js';
import type { MediaRepository } from '../../media/media.repository.js';
import type { MediaFile } from '../../media/media.types.js';
import { planPlayback } from '../../media/playback-planner.js';
import type { JobRepository } from '../job.repository.js';
import { sanitizeSegments } from '../segment-sanitizer.js';
import type { TranscriptRepository } from '../transcript.repository.js';
import type { Transcript, TranscriptionJob } from '../transcription.types.js';
import { JobWorkspace } from './job-workspace.js';
import { overallProgress, ProgressReporter } from './progress-reporter.js';

export interface PipelineDependencies {
  mediaRepository: MediaRepository;
  jobRepository: JobRepository;
  transcriptRepository: TranscriptRepository;
  storage: StorageProvider;
  audioExtractor: AudioExtractor;
  transcriber: Transcriber;
  playbackPreparer: PlaybackPreparer;
  runInTransaction: <T>(work: () => T) => T;
  logger: Logger;
  settings: {
    tempDir: string;
    chunkSeconds: number;
    enhanceAudio: boolean;
    processTimeoutMs: number;
  };
}

/**
 * Executes one transcription job end-to-end:
 *
 *   preparing_playback → extracting_audio → transcribing (chunk by chunk) → finalizing
 *
 * Every completed chunk is committed together with the job's checkpoint in a single
 * transaction, so a crash or retry resumes exactly where it stopped and partial
 * transcripts are visible to clients while processing continues.
 */
export class TranscriptionPipeline {
  constructor(private readonly deps: PipelineDependencies) {}

  async run(job: TranscriptionJob, signal: AbortSignal): Promise<void> {
    const { jobRepository } = this.deps;
    const log = this.deps.logger.child({ jobId: job.id, mediaId: job.mediaId });
    const progress = new ProgressReporter((stage, value) =>
      jobRepository.updateProgress(job.id, stage, value),
    );

    const media = this.deps.mediaRepository.findById(job.mediaId);

    if (!media) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Media file no longer exists', { retryable: false });
    }

    const sourcePath = await this.deps.storage.getLocalPath(media.storageKey);
    const workspace = new JobWorkspace(this.deps.settings.tempDir, job.id);
    await workspace.prepare();

    progress.report('preparing_playback', 0);
    await this.preparePlayback(media, sourcePath, signal, log);

    const chunks = await this.extractAudio(job, sourcePath, workspace, progress, signal, log);
    const transcript = this.getOrCreateTranscript(job);

    await this.transcribeChunks(job, transcript, chunks, progress, signal, log);

    progress.report('finalizing', 0);
    this.deps.runInTransaction(() => {
      this.deps.transcriptRepository.finalize(transcript.id);
      jobRepository.markCompleted(job.id);
    });

    log.info('Transcription completed');
  }

  /** Remove the job's scratch files; called by the queue once the job is terminal. */
  async cleanup(jobId: string): Promise<void> {
    await new JobWorkspace(this.deps.settings.tempDir, jobId).destroy();
  }

  private async preparePlayback(
    media: MediaFile,
    sourcePath: string,
    signal: AbortSignal,
    log: Logger,
  ) {
    const plan = planPlayback(media);

    if (!plan || media.playbackKey) {
      return;
    }

    const key = StorageKeys.playback(media.id, plan.extension);

    try {
      log.info({ plan }, 'Preparing browser-compatible playback rendition');
      const outputPath = await this.deps.storage.getWritablePath(key);
      await this.deps.playbackPreparer.prepare(sourcePath, outputPath, plan, signal);
      this.deps.mediaRepository.setPlaybackKey(media.id, key);
    } catch (error) {
      if (isAppError(error) && error.code === ErrorCode.JOB_CANCELLED) {
        throw error;
      }

      // Graceful degradation: a transcript is still valuable even if in-browser preview isn't.
      log.warn({ err: error }, 'Playback preparation failed; continuing with transcription');
    }
  }

  private async extractAudio(
    job: TranscriptionJob,
    sourcePath: string,
    workspace: JobWorkspace,
    progress: ProgressReporter,
    signal: AbortSignal,
    log: Logger,
  ): Promise<AudioChunk[]> {
    const { chunkSeconds, enhanceAudio, processTimeoutMs } = this.deps.settings;

    const existing = await workspace.loadChunks(chunkSeconds);
    if (existing) {
      log.info(
        { chunks: existing.length, resumeFrom: job.chunksCompleted },
        'Reusing extracted audio chunks',
      );
      return existing;
    }

    // Without the original chunks, a partial checkpoint can't be trusted — start clean.
    if (job.chunksCompleted > 0) {
      this.resetCheckpoint(job);
    }

    await workspace.reset();
    progress.report('extracting_audio', 0);

    const media = this.deps.mediaRepository.findById(job.mediaId);
    const durationMs = media?.durationMs ?? null;

    const chunks = await this.deps.audioExtractor.extract(sourcePath, workspace.dir, {
      chunkSeconds,
      enhance: enhanceAudio,
      signal,
      timeoutMs: processTimeoutMs,
      onProgress: (processedMs) => {
        if (durationMs) progress.report('extracting_audio', processedMs / durationMs);
      },
    });

    await workspace.saveChunks(chunkSeconds, chunks);
    this.deps.jobRepository.setChunkCount(job.id, chunks.length);
    log.info({ chunks: chunks.length }, 'Audio extracted');

    return chunks;
  }

  private getOrCreateTranscript(job: TranscriptionJob): Transcript {
    const { transcriptRepository, transcriber } = this.deps;

    return (
      transcriptRepository.findByJobId(job.id) ??
      transcriptRepository.create({
        id: randomUUID(),
        jobId: job.id,
        mediaId: job.mediaId,
        language: transcriber.language,
        model: transcriber.modelName,
      })
    );
  }

  private async transcribeChunks(
    job: TranscriptionJob,
    transcript: Transcript,
    chunks: AudioChunk[],
    progress: ProgressReporter,
    signal: AbortSignal,
    log: Logger,
  ): Promise<void> {
    const { transcriber, transcriptRepository, jobRepository } = this.deps;
    const totalMs = chunks.at(-1)?.endMs ?? 0;
    const startIndex = this.deps.jobRepository.findById(job.id)?.chunksCompleted ?? 0;

    progress.report('transcribing', totalMs ? (chunks[startIndex]?.startMs ?? 0) / totalMs : 0);

    for (const chunk of chunks.slice(startIndex)) {
      log.debug({ chunk: chunk.index, of: chunks.length }, 'Transcribing chunk');

      const rawSegments = await transcriber.transcribe(chunk.path, {
        signal,
        timeoutMs: this.deps.settings.processTimeoutMs,
        onProgress: (processedMs) => {
          if (totalMs) progress.report('transcribing', (chunk.startMs + processedMs) / totalMs);
        },
      });

      const segments = sanitizeSegments(rawSegments, {
        offsetMs: chunk.startMs,
        chunkEndMs: chunk.endMs,
        previousText: transcriptRepository.lastSegmentText(transcript.id),
      });

      const completed = chunk.index + 1;
      const fraction = totalMs ? chunk.endMs / totalMs : completed / chunks.length;

      // Segments and checkpoint are committed atomically: never "segments without checkpoint".
      this.deps.runInTransaction(() => {
        transcriptRepository.appendSegments(transcript.id, segments);
        jobRepository.setChunksCompleted(
          job.id,
          completed,
          overallProgress('transcribing', fraction),
        );
      });
    }
  }

  private resetCheckpoint(job: TranscriptionJob): void {
    const transcript = this.deps.transcriptRepository.findByJobId(job.id);

    this.deps.runInTransaction(() => {
      if (transcript) this.deps.transcriptRepository.deleteSegments(transcript.id);
      this.deps.jobRepository.setChunksCompleted(job.id, 0, overallProgress('extracting_audio', 0));
    });
  }
}

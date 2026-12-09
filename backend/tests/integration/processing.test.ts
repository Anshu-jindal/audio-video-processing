import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AppError } from '../../src/shared/errors/app-error.js';
import { ErrorCode } from '../../src/shared/errors/error-codes.js';
import {
  createTestContext,
  waitFor,
  type TestContext,
  type TestUser,
} from '../helpers/test-context.js';

/**
 * Queue + pipeline behaviour, driven through the services (no HTTP) with fake FFmpeg
 * adapters and a real SQLite schema.
 */
describe('transcription processing', () => {
  let ctx: TestContext;
  let owner: TestUser;

  const ingest = async (name = 'talk.mp3') => {
    const source = path.join(ctx.rootDir, name);
    await writeFile(source, 'fake-bytes');

    return ctx.container.services.media.ingestUpload(owner.auth, {
      path: source,
      originalName: name,
      sizeBytes: 10,
    });
  };

  const jobStatus = (jobId: string) => ctx.container.repositories.jobs.findById(jobId)?.status;

  beforeEach(async () => {
    ctx = createTestContext();
    owner = await ctx.createUser();
    ctx.container.queue.start();
  });

  afterEach(async () => {
    await ctx.dispose();
  });

  it('transcribes every chunk and stores offset, sanitized segments', async () => {
    const media = await ingest();
    const job = ctx.container.services.transcription.requestTranscription(owner.auth, media.id);

    await waitFor(() => jobStatus(job.id) === 'completed');

    const view = ctx.container.services.transcription.getTranscript(owner.auth, media.id);

    expect(view.isPartial).toBe(false);
    expect(view.segments).toEqual([
      { seq: 0, startMs: 0, endMs: 4_000, text: 'Hello from chunk_0.' },
      { seq: 1, startMs: 4_000, endMs: 9_000, text: 'Second sentence of chunk_0.' },
      { seq: 2, startMs: 10_000, endMs: 14_000, text: 'Hello from chunk_1.' },
      { seq: 3, startMs: 14_000, endMs: 19_000, text: 'Second sentence of chunk_1.' },
    ]);
    expect(view.transcript.wordCount).toBe(14);
    expect(ctx.container.repositories.jobs.findById(job.id)).toMatchObject({
      progress: 1,
      chunkCount: 2,
      chunksCompleted: 2,
    });
  });

  it('retries a transient failure and resumes from the last completed chunk', async () => {
    // chunk_0 succeeds, chunk_1 fails once, then succeeds on the retry.
    ctx.fakes.transcriber.transcribe = wrapFailOnCall(
      ctx.fakes.transcriber.transcribe.bind(ctx.fakes.transcriber),
      2,
    );

    const media = await ingest();
    const job = ctx.container.services.transcription.requestTranscription(owner.auth, media.id);

    await waitFor(() => jobStatus(job.id) === 'completed');

    const finished = ctx.container.repositories.jobs.findById(job.id);
    expect(finished?.attempts).toBe(2);
    // Audio was extracted once and chunk_0 was not transcribed twice.
    expect(ctx.fakes.extractor.calls).toBe(1);
    expect(
      ctx.container.services.transcription.getTranscript(owner.auth, media.id).segments,
    ).toHaveLength(4);
  });

  it('fails permanently on non-retryable errors without retrying', async () => {
    ctx.fakes.transcriber.failures.push(
      new AppError(ErrorCode.MEDIA_CORRUPTED, 'cannot decode', { retryable: false }),
    );

    const media = await ingest();
    const job = ctx.container.services.transcription.requestTranscription(owner.auth, media.id);

    await waitFor(() => jobStatus(job.id) === 'failed');

    expect(ctx.container.repositories.jobs.findById(job.id)).toMatchObject({
      attempts: 1,
      errorCode: ErrorCode.MEDIA_CORRUPTED,
    });
  });

  it('gives up after maxAttempts retryable failures', async () => {
    const transient = () =>
      new AppError(ErrorCode.TRANSCRIPTION_FAILED, 'flaky', { retryable: true });
    ctx.fakes.transcriber.failures.push(transient(), transient(), transient());

    const media = await ingest();
    const job = ctx.container.services.transcription.requestTranscription(owner.auth, media.id);

    await waitFor(() => jobStatus(job.id) === 'failed');

    expect(ctx.container.repositories.jobs.findById(job.id)?.attempts).toBe(3);
  });

  it('cancels a running job, kills work via AbortSignal and cleans its workspace', async () => {
    ctx.fakes.transcriber.hang = true;

    const media = await ingest();
    const job = ctx.container.services.transcription.requestTranscription(owner.auth, media.id);
    const workspace = path.join(ctx.container.config.paths.temp, 'jobs', job.id);

    await waitFor(() => ctx.fakes.transcriber.calls.length > 0);
    expect(existsSync(workspace)).toBe(true);

    ctx.container.services.transcription.cancelJob(owner.auth, job.id);

    await waitFor(() => !existsSync(workspace));
    expect(jobStatus(job.id)).toBe('cancelled');
  });

  it('produces a playback rendition for formats browsers cannot play', async () => {
    const media = await ingest('lecture.avi');
    const job = ctx.container.services.transcription.requestTranscription(owner.auth, media.id);

    await waitFor(() => jobStatus(job.id) === 'completed');

    expect(ctx.fakes.playback.plans).toEqual([
      // MPEG-4 Part 2 video must be re-encoded; the fake probe reports AAC audio, which is copied.
      { kind: 'video', extension: 'mp4', videoAction: 'encode', audioAction: 'copy' },
    ]);
    expect(ctx.container.repositories.media.findById(media.id)?.playbackKey).toBe(
      `${media.id}/playback.mp4`,
    );
  });

  it('still completes the transcript when playback conversion fails (graceful degradation)', async () => {
    ctx.fakes.playback.shouldFail = true;

    const media = await ingest('lecture.avi');
    const job = ctx.container.services.transcription.requestTranscription(owner.auth, media.id);

    await waitFor(() => jobStatus(job.id) === 'completed');

    expect(ctx.container.repositories.media.findById(media.id)?.playbackKey).toBeNull();
  });

  it('resumes interrupted jobs after a restart', async () => {
    const media = await ingest();
    await ctx.container.queue.stop();

    const job = ctx.container.services.transcription.requestTranscription(owner.auth, media.id);
    // Simulate a crash mid-processing: the row is left in `processing`.
    ctx.container.repositories.jobs.claimNext();
    expect(jobStatus(job.id)).toBe('processing');

    ctx.container.queue.start();

    await waitFor(() => jobStatus(job.id) === 'completed');
  });
});

/** Make the n-th call (1-based) to `fn` throw a retryable error. */
function wrapFailOnCall<T extends (...args: never[]) => Promise<unknown>>(
  fn: T,
  failingCall: number,
): T {
  let calls = 0;

  return (async (...args: Parameters<T>) => {
    calls += 1;

    if (calls === failingCall) {
      throw new AppError(ErrorCode.TRANSCRIPTION_FAILED, 'transient', { retryable: true });
    }

    return fn(...args);
  }) as T;
}

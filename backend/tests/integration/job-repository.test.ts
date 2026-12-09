import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, type Database } from '../../src/db/database.js';
import { runMigrations } from '../../src/db/migrator.js';
import { UserRepository } from '../../src/modules/auth/user.repository.js';
import { MediaRepository } from '../../src/modules/media/media.repository.js';
import { JobRepository } from '../../src/modules/transcription/job.repository.js';
import { isoFromNow } from '../../src/shared/utils/time.js';

describe('JobRepository (SQLite)', () => {
  let db: Database;
  let jobs: JobRepository;
  let mediaId: string;

  const newJob = (forMedia = mediaId) =>
    jobs.create({
      id: randomUUID(),
      mediaId: forMedia,
      maxAttempts: 3,
      model: 'm',
      language: 'en',
    });

  let ownerId: string;

  const insertMedia = () => {
    const id = randomUUID();

    new MediaRepository(db).insert({
      id,
      ownerId,
      originalName: 'a.mp3',
      source: 'upload',
      storageKey: `${id}/original.mp3`,
      extension: 'mp3',
      mimeType: 'audio/mpeg',
      sizeBytes: 10,
      kind: 'audio',
      containerFormat: 'mp3',
      durationMs: 1000,
      bitRate: null,
      audioCodec: 'mp3',
      audioSampleRate: 44100,
      audioChannels: 2,
      videoCodec: null,
      videoWidth: null,
      videoHeight: null,
    });

    return id;
  };

  beforeEach(() => {
    db = openDatabase(':memory:');
    runMigrations(db);
    jobs = new JobRepository(db);
    ownerId = new UserRepository(db).insert({
      id: randomUUID(),
      email: 'owner@example.com',
      name: 'Owner',
      passwordHash: 'x',
      role: 'user',
    }).id;
    mediaId = insertMedia();
  });

  afterEach(() => db.close());

  it('applies migrations idempotently', () => {
    expect(runMigrations(db).applied).toEqual([]);
  });

  it('claims the oldest runnable job and increments attempts', () => {
    const first = newJob();
    newJob(insertMedia());

    const claimed = jobs.claimNext();

    expect(claimed?.id).toBe(first.id);
    expect(claimed?.status).toBe('processing');
    expect(claimed?.attempts).toBe(1);
  });

  it('does not claim jobs scheduled for the future (backoff)', () => {
    const job = newJob();
    jobs.claimNext();
    jobs.scheduleRetry(job.id, isoFromNow(60_000), 'X', 'boom');

    expect(jobs.claimNext()).toBeNull();
    expect(jobs.findById(job.id)).toMatchObject({ status: 'queued', errorCode: 'X' });
  });

  it('enforces a single active job per media file', () => {
    newJob();

    expect(() => newJob()).toThrow(/UNIQUE/);
  });

  it('allows a new job once the previous one finished', () => {
    const job = newJob();
    jobs.claimNext();
    jobs.markFailed(job.id, 'E', 'failed');

    expect(() => newJob()).not.toThrow();
  });

  it('guards transitions so a cancelled job cannot be completed later', () => {
    const job = newJob();
    jobs.claimNext();

    expect(jobs.markCancelled(job.id)).toBe(true);
    expect(jobs.markCompleted(job.id)).toBe(false);
    expect(jobs.findById(job.id)?.status).toBe('cancelled');
  });

  it('re-queues interrupted jobs on startup, keeping their checkpoint', () => {
    const job = newJob();
    jobs.claimNext();
    jobs.setChunksCompleted(job.id, 2, 0.5);

    expect(jobs.requeueInterrupted()).toBe(1);
    expect(jobs.findById(job.id)).toMatchObject({ status: 'queued', chunksCompleted: 2 });
  });

  it('returns the latest job per media in one query', () => {
    const otherMedia = insertMedia();
    const old = newJob();
    jobs.claimNext();
    jobs.markFailed(old.id, 'E', 'x');
    const latest = newJob();
    const other = newJob(otherMedia);

    const map = jobs.findLatestByMediaIds([mediaId, otherMedia]);

    expect(map.get(mediaId)?.id).toBe(latest.id);
    expect(map.get(otherMedia)?.id).toBe(other.id);
  });

  it('cascades job deletion with the media file', () => {
    const job = newJob();
    new MediaRepository(db).delete(mediaId);

    expect(jobs.findById(job.id)).toBeNull();
  });
});

import type { Database } from '../../db/database.js';
import { nowIso } from '../../shared/utils/time.js';
import type { JobStage, JobStatus, TranscriptionJob } from './transcription.types.js';

interface JobRow {
  id: string;
  media_id: string;
  status: JobStatus;
  stage: JobStage | null;
  progress: number;
  attempts: number;
  max_attempts: number;
  run_after: string;
  chunk_count: number | null;
  chunks_completed: number;
  model: string;
  language: string;
  error_code: string | null;
  error_message: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
}

const toJob = (row: JobRow): TranscriptionJob => ({
  id: row.id,
  mediaId: row.media_id,
  status: row.status,
  stage: row.stage,
  progress: row.progress,
  attempts: row.attempts,
  maxAttempts: row.max_attempts,
  runAfter: row.run_after,
  chunkCount: row.chunk_count,
  chunksCompleted: row.chunks_completed,
  model: row.model,
  language: row.language,
  errorCode: row.error_code,
  errorMessage: row.error_message,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export interface NewJob {
  id: string;
  mediaId: string;
  maxAttempts: number;
  model: string;
  language: string;
}

export class JobRepository {
  constructor(private readonly db: Database) {}

  create(job: NewJob): TranscriptionJob {
    const timestamp = nowIso();

    this.db
      .prepare(
        `INSERT INTO transcription_jobs
           (id, media_id, status, max_attempts, model, language, run_after, created_at, updated_at)
         VALUES
           (@id, @mediaId, 'queued', @maxAttempts, @model, @language, @timestamp, @timestamp, @timestamp)`,
      )
      .run({ ...job, timestamp });

    return this.findById(job.id) as TranscriptionJob;
  }

  findById(id: string): TranscriptionJob | null {
    const row = this.db
      .prepare<[string], JobRow>('SELECT * FROM transcription_jobs WHERE id = ?')
      .get(id);

    return row ? toJob(row) : null;
  }

  findActiveByMedia(mediaId: string): TranscriptionJob | null {
    const row = this.db
      .prepare<[string], JobRow>(
        `SELECT * FROM transcription_jobs
         WHERE media_id = ? AND status IN ('queued', 'processing')`,
      )
      .get(mediaId);

    return row ? toJob(row) : null;
  }

  listByMedia(mediaId: string): TranscriptionJob[] {
    return this.db
      .prepare<[string], JobRow>(
        'SELECT * FROM transcription_jobs WHERE media_id = ? ORDER BY created_at DESC, rowid DESC',
      )
      .all(mediaId)
      .map(toJob);
  }

  /** Latest job per media id, for decorating list views in a single query. */
  findLatestByMediaIds(mediaIds: string[]): Map<string, TranscriptionJob> {
    if (mediaIds.length === 0) {
      return new Map();
    }

    const placeholders = mediaIds.map(() => '?').join(', ');
    const rows = this.db
      .prepare<string[], JobRow>(
        `SELECT j.* FROM transcription_jobs j
         WHERE j.media_id IN (${placeholders})
           AND j.rowid = (
             SELECT j2.rowid FROM transcription_jobs j2
             WHERE j2.media_id = j.media_id
             ORDER BY j2.created_at DESC, j2.rowid DESC
             LIMIT 1
           )`,
      )
      .all(...mediaIds);

    return new Map(rows.map((row) => [row.media_id, toJob(row)]));
  }

  /**
   * Atomically take the oldest runnable job. `BEGIN IMMEDIATE` grabs the write lock
   * up-front, so even multiple worker processes sharing the file can't claim the same job.
   */
  claimNext(): TranscriptionJob | null {
    const claim = this.db.transaction((now: string) => {
      const row = this.db
        .prepare<[string], { id: string }>(
          `SELECT id FROM transcription_jobs
           WHERE status = 'queued' AND run_after <= ?
           ORDER BY created_at, rowid
           LIMIT 1`,
        )
        .get(now);

      if (!row) {
        return null;
      }

      this.db
        .prepare(
          `UPDATE transcription_jobs
           SET status = 'processing',
               attempts = attempts + 1,
               started_at = COALESCE(started_at, @now),
               error_code = NULL,
               error_message = NULL,
               updated_at = @now
           WHERE id = @id`,
        )
        .run({ id: row.id, now });

      return row.id;
    });

    const claimedId = claim.immediate(nowIso());

    return claimedId ? this.findById(claimedId) : null;
  }

  updateProgress(id: string, stage: JobStage, progress: number): void {
    this.db
      .prepare('UPDATE transcription_jobs SET stage = ?, progress = ?, updated_at = ? WHERE id = ?')
      .run(stage, clampProgress(progress), nowIso(), id);
  }

  setChunkCount(id: string, chunkCount: number): void {
    this.db
      .prepare('UPDATE transcription_jobs SET chunk_count = ?, updated_at = ? WHERE id = ?')
      .run(chunkCount, nowIso(), id);
  }

  setChunksCompleted(id: string, chunksCompleted: number, progress: number): void {
    this.db
      .prepare(
        `UPDATE transcription_jobs
         SET chunks_completed = ?, progress = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(chunksCompleted, clampProgress(progress), nowIso(), id);
  }

  /*
   * State transitions are guarded by the expected current status, so a late write
   * (e.g. a job finishing a split-second after the user cancelled it) can't resurrect it.
   */

  markCompleted(id: string): boolean {
    const now = nowIso();

    return (
      this.db
        .prepare(
          `UPDATE transcription_jobs
           SET status = 'completed', stage = NULL, progress = 1, finished_at = ?, updated_at = ?
           WHERE id = ? AND status = 'processing'`,
        )
        .run(now, now, id).changes > 0
    );
  }

  markFailed(id: string, errorCode: string, errorMessage: string): boolean {
    return this.finishWith(id, 'failed', errorCode, errorMessage, ['processing']);
  }

  markCancelled(id: string): boolean {
    return this.finishWith(id, 'cancelled', 'JOB_CANCELLED', 'Cancelled by user', [
      'queued',
      'processing',
    ]);
  }

  /** Put a failed attempt back in the queue, not to be picked up before `runAfter`. */
  scheduleRetry(id: string, runAfter: string, errorCode: string, errorMessage: string): boolean {
    return (
      this.db
        .prepare(
          `UPDATE transcription_jobs
           SET status = 'queued', run_after = ?, error_code = ?, error_message = ?, updated_at = ?
           WHERE id = ? AND status = 'processing'`,
        )
        .run(runAfter, errorCode, errorMessage, nowIso(), id).changes > 0
    );
  }

  /**
   * Crash recovery: jobs left `processing` by a previous process are re-queued.
   * Their chunk checkpoint is preserved, so they resume rather than restart.
   */
  requeueInterrupted(): number {
    return this.db
      .prepare(
        `UPDATE transcription_jobs
         SET status = 'queued', run_after = @now, updated_at = @now
         WHERE status = 'processing'`,
      )
      .run({ now: nowIso() }).changes;
  }

  /** Ids of jobs that still need their temp workspace (anything not in a terminal state). */
  listActiveIds(): Set<string> {
    const rows = this.db
      .prepare<[], { id: string }>(
        `SELECT id FROM transcription_jobs WHERE status IN ('queued', 'processing')`,
      )
      .all();

    return new Set(rows.map((row) => row.id));
  }

  private finishWith(
    id: string,
    status: JobStatus,
    errorCode: string,
    errorMessage: string,
    fromStatuses: JobStatus[],
  ): boolean {
    const now = nowIso();
    const allowed = fromStatuses.map((value) => `'${value}'`).join(', ');

    return (
      this.db
        .prepare(
          `UPDATE transcription_jobs
           SET status = ?, error_code = ?, error_message = ?, finished_at = ?, updated_at = ?
           WHERE id = ? AND status IN (${allowed})`,
        )
        .run(status, errorCode, errorMessage, now, now, id).changes > 0
    );
  }
}

const clampProgress = (value: number) => Math.min(1, Math.max(0, value));

import type { Database } from '../../db/database.js';
import { nowIso } from '../../shared/utils/time.js';
import type { NewSegment, Transcript, TranscriptSegment } from './transcription.types.js';

interface TranscriptRow {
  id: string;
  job_id: string;
  media_id: string;
  language: string;
  model: string;
  full_text: string | null;
  segment_count: number;
  word_count: number;
  created_at: string;
  completed_at: string | null;
}

interface SegmentRow {
  seq: number;
  start_ms: number;
  end_ms: number;
  text: string;
}

const toTranscript = (row: TranscriptRow): Transcript => ({
  id: row.id,
  jobId: row.job_id,
  mediaId: row.media_id,
  language: row.language,
  model: row.model,
  fullText: row.full_text,
  segmentCount: row.segment_count,
  wordCount: row.word_count,
  createdAt: row.created_at,
  completedAt: row.completed_at,
});

const toSegment = (row: SegmentRow): TranscriptSegment => ({
  seq: row.seq,
  startMs: row.start_ms,
  endMs: row.end_ms,
  text: row.text,
});

export interface NewTranscript {
  id: string;
  jobId: string;
  mediaId: string;
  language: string;
  model: string;
}

export interface SegmentRange {
  fromMs?: number;
  toMs?: number;
}

export class TranscriptRepository {
  constructor(private readonly db: Database) {}

  create(transcript: NewTranscript): Transcript {
    this.db
      .prepare(
        `INSERT INTO transcripts (id, job_id, media_id, language, model, created_at)
         VALUES (@id, @jobId, @mediaId, @language, @model, @createdAt)`,
      )
      .run({ ...transcript, createdAt: nowIso() });

    return this.findByJobId(transcript.jobId) as Transcript;
  }

  findByJobId(jobId: string): Transcript | null {
    const row = this.db
      .prepare<[string], TranscriptRow>('SELECT * FROM transcripts WHERE job_id = ?')
      .get(jobId);

    return row ? toTranscript(row) : null;
  }

  /**
   * The transcript to show for a media file: the newest one whose job is either finished
   * successfully or still running (so partial results stream in). Failed and cancelled
   * attempts are ignored, so a broken re-run never hides an earlier good transcript.
   */
  findCurrentForMedia(mediaId: string): Transcript | null {
    const row = this.db
      .prepare<[string], TranscriptRow>(
        `SELECT t.* FROM transcripts t
         JOIN transcription_jobs j ON j.id = t.job_id
         WHERE t.media_id = ? AND j.status IN ('completed', 'processing', 'queued')
         ORDER BY
           CASE WHEN j.status = 'completed' THEN 1 ELSE 0 END ASC,
           t.created_at DESC
         LIMIT 1`,
      )
      .get(mediaId);

    return row ? toTranscript(row) : null;
  }

  /** Segments in time order, optionally restricted to those overlapping [fromMs, toMs]. */
  listSegments(transcriptId: string, range: SegmentRange = {}): TranscriptSegment[] {
    return this.db
      .prepare<{ transcriptId: string; fromMs: number | null; toMs: number | null }, SegmentRow>(
        `SELECT seq, start_ms, end_ms, text FROM transcript_segments
         WHERE transcript_id = @transcriptId
           AND (@fromMs IS NULL OR end_ms >= @fromMs)
           AND (@toMs IS NULL OR start_ms <= @toMs)
         ORDER BY start_ms, seq`,
      )
      .all({ transcriptId, fromMs: range.fromMs ?? null, toMs: range.toMs ?? null })
      .map(toSegment);
  }

  /** Text of the last stored segment; used to de-duplicate across chunk boundaries. */
  lastSegmentText(transcriptId: string): string | null {
    const row = this.db
      .prepare<[string], { text: string }>(
        'SELECT text FROM transcript_segments WHERE transcript_id = ? ORDER BY seq DESC LIMIT 1',
      )
      .get(transcriptId);

    return row?.text ?? null;
  }

  appendSegments(transcriptId: string, segments: NewSegment[]): void {
    if (segments.length === 0) {
      return;
    }

    const { maxSeq } = this.db
      .prepare<[string], { maxSeq: number }>(
        'SELECT COALESCE(MAX(seq), -1) AS maxSeq FROM transcript_segments WHERE transcript_id = ?',
      )
      .get(transcriptId) ?? { maxSeq: -1 };

    const insert = this.db.prepare(
      `INSERT INTO transcript_segments (transcript_id, seq, start_ms, end_ms, text)
       VALUES (?, ?, ?, ?, ?)`,
    );

    segments.forEach((segment, offset) => {
      insert.run(transcriptId, maxSeq + 1 + offset, segment.startMs, segment.endMs, segment.text);
    });
  }

  deleteSegments(transcriptId: string): void {
    this.db.prepare('DELETE FROM transcript_segments WHERE transcript_id = ?').run(transcriptId);
  }

  /** Materialise the denormalised summary columns once all segments are in. */
  finalize(transcriptId: string): Transcript {
    const segments = this.listSegments(transcriptId);
    const fullText = segments.map((segment) => segment.text).join(' ');
    const wordCount = fullText.split(/\s+/).filter(Boolean).length;

    this.db
      .prepare(
        `UPDATE transcripts
         SET full_text = ?, segment_count = ?, word_count = ?, completed_at = ?
         WHERE id = ?`,
      )
      .run(fullText, segments.length, wordCount, nowIso(), transcriptId);

    const row = this.db
      .prepare<[string], TranscriptRow>('SELECT * FROM transcripts WHERE id = ?')
      .get(transcriptId);

    return toTranscript(row as TranscriptRow);
  }
}

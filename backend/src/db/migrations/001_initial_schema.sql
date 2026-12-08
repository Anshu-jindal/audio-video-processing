-- ============================================================================
-- 001 · Initial schema
--
--   media_files ──< transcription_jobs ──1 transcripts ──< transcript_segments
--
-- Conventions
--   • Primary keys are UUIDv4 strings (portable to Postgres `uuid`, safe to expose).
--   • Timestamps are ISO-8601 UTC strings (lexicographically sortable).
--   • Durations / offsets are INTEGER milliseconds — no floating point drift.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- media_files: one row per uploaded / imported file + probed technical metadata
-- ----------------------------------------------------------------------------
CREATE TABLE media_files (
  id                 TEXT    PRIMARY KEY,
  original_name      TEXT    NOT NULL,
  source             TEXT    NOT NULL DEFAULT 'upload' CHECK (source IN ('upload', 'import')),
  storage_key        TEXT    NOT NULL,
  playback_key       TEXT,
  extension          TEXT    NOT NULL,
  mime_type          TEXT,
  size_bytes         INTEGER NOT NULL CHECK (size_bytes >= 0),

  media_kind         TEXT    NOT NULL CHECK (media_kind IN ('audio', 'video')),
  container_format   TEXT,
  duration_ms        INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
  bit_rate           INTEGER,
  audio_codec        TEXT,
  audio_sample_rate  INTEGER,
  audio_channels     INTEGER,
  video_codec        TEXT,
  video_width        INTEGER,
  video_height       INTEGER,

  created_at         TEXT    NOT NULL,
  updated_at         TEXT    NOT NULL
);

CREATE INDEX idx_media_files_created_at ON media_files (created_at DESC);

-- ----------------------------------------------------------------------------
-- transcription_jobs: the durable work queue + processing state machine
--
--   queued ──▶ processing ──▶ completed
--     ▲            │
--     └── retry ───┤ (retryable error, attempts < max_attempts)
--                  └──▶ failed | cancelled
-- ----------------------------------------------------------------------------
CREATE TABLE transcription_jobs (
  id                TEXT    PRIMARY KEY,
  media_id          TEXT    NOT NULL REFERENCES media_files (id) ON DELETE CASCADE,

  status            TEXT    NOT NULL DEFAULT 'queued'
                    CHECK (status IN ('queued', 'processing', 'completed', 'failed', 'cancelled')),
  stage             TEXT    CHECK (stage IS NULL OR stage IN
                    ('preparing_playback', 'extracting_audio', 'transcribing', 'finalizing')),
  progress          REAL    NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 1),

  attempts          INTEGER NOT NULL DEFAULT 0,
  max_attempts      INTEGER NOT NULL DEFAULT 3,
  run_after         TEXT    NOT NULL,

  -- Chunk checkpointing: a retried job resumes after the last completed chunk.
  chunk_count       INTEGER,
  chunks_completed  INTEGER NOT NULL DEFAULT 0,

  model             TEXT    NOT NULL,
  language          TEXT    NOT NULL,

  error_code        TEXT,
  error_message     TEXT,

  started_at        TEXT,
  finished_at       TEXT,
  created_at        TEXT    NOT NULL,
  updated_at        TEXT    NOT NULL
);

-- Queue polling: "oldest runnable queued job".
CREATE INDEX idx_jobs_claim ON transcription_jobs (status, run_after, created_at);

-- Job history per media, newest first.
CREATE INDEX idx_jobs_media ON transcription_jobs (media_id, created_at DESC);

-- At most one in-flight job per media file (prevents duplicate concurrent work).
CREATE UNIQUE INDEX uq_jobs_one_active_per_media
  ON transcription_jobs (media_id)
  WHERE status IN ('queued', 'processing');

-- ----------------------------------------------------------------------------
-- transcripts: the output of one job (1:1). Re-running creates a new version.
-- ----------------------------------------------------------------------------
CREATE TABLE transcripts (
  id              TEXT    PRIMARY KEY,
  job_id          TEXT    NOT NULL UNIQUE REFERENCES transcription_jobs (id) ON DELETE CASCADE,
  media_id        TEXT    NOT NULL REFERENCES media_files (id) ON DELETE CASCADE,

  language        TEXT    NOT NULL,
  model           TEXT    NOT NULL,
  full_text       TEXT,
  segment_count   INTEGER NOT NULL DEFAULT 0,
  word_count      INTEGER NOT NULL DEFAULT 0,

  created_at      TEXT    NOT NULL,
  completed_at    TEXT
);

CREATE INDEX idx_transcripts_media ON transcripts (media_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- transcript_segments: time-coded text. Read in time order and range-queried
-- by playback position, hence the (transcript_id, start_ms) index.
-- ----------------------------------------------------------------------------
CREATE TABLE transcript_segments (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  transcript_id   TEXT    NOT NULL REFERENCES transcripts (id) ON DELETE CASCADE,
  seq             INTEGER NOT NULL,
  start_ms        INTEGER NOT NULL CHECK (start_ms >= 0),
  end_ms          INTEGER NOT NULL,
  text            TEXT    NOT NULL,

  CHECK (end_ms >= start_ms),
  UNIQUE (transcript_id, seq)
);

CREATE INDEX idx_segments_timeline ON transcript_segments (transcript_id, start_ms);

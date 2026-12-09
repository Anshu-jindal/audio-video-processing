# Database Design

The schema lives in two migrations:

- [`001_initial_schema.sql`](../backend/src/db/migrations/001_initial_schema.sql): media and transcription.
- [`002_authentication.sql`](../backend/src/db/migrations/002_authentication.sql): users, sessions and ownership.

They are applied by a small forward-only migration runner (`migrator.ts`): each file runs once, inside a
transaction, and is recorded in `schema_migrations`. Migrations run automatically at startup, or
manually with `npm run migrate -w backend`.

## Entity relationships

```
users 1 ──< auth_sessions 1 ──< refresh_tokens
  │
  └──< media_files 1 ──< transcription_jobs 1 ── 0..1 transcripts 1 ──< transcript_segments

login_attempts   (keyed by normalised email, independent of users)
app_settings     (key/value)
```

| Table            | Purpose                                                                                                                                                               |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`          | Account: email (unique, `COLLATE NOCASE`), name, argon2id `password_hash`, `role` (admin/user), `status` (active/disabled), `password_changed_at`, `last_login_at`    |
| `auth_sessions`  | One row per sign-in or device: user agent, IP, `idle_expires_at` (sliding) and `absolute_expires_at`, `revoked_at` plus `revoked_reason`. Access tokens carry this id |
| `refresh_tokens` | **SHA-256 hashes** of refresh tokens per session. `rotated_at` marks consumed tokens; presenting one again revokes the session                                        |
| `login_attempts` | Brute-force lockout counters (`failures`, `first_failed_at`, `locked_until`), also tracked for emails that have no account                                            |
| `app_settings`   | Runtime settings changeable by admins (e.g. `signup_enabled`)                                                                                                         |

| Table                 | Purpose                                                                                                                                                                            |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `media_files`         | One row per uploaded or imported file: storage keys plus the technical metadata probed by ffprobe (kind, container, duration, codecs, sample rate, channels, resolution, bit rate) |
| `transcription_jobs`  | The durable work queue and processing state machine: status, stage, progress, attempts, backoff (`run_after`), chunk checkpoint, last error                                        |
| `transcripts`         | The output of one job (1:1 with `job_id`), with denormalised summary fields (`full_text`, `segment_count`, `word_count`)                                                           |
| `transcript_segments` | Time-coded text: `(transcript_id, seq, start_ms, end_ms, text)`                                                                                                                    |

## Authentication design decisions

1. **Secrets are never stored usable.**
   - Passwords are stored as argon2id PHC strings.
   - Refresh tokens are stored only as SHA-256 hashes. They are 256-bit random values, so a fast hash is
     safe here, unlike for passwords.
   - Access tokens are not stored at all.
2. **Sessions are rows, not just tokens.** Revocation, "sign out other devices", idle and absolute
   expiry, and the sessions list all fall out of the `auth_sessions` table. Revoked rows are kept for 30
   days for auditing, then purged hourly with expired ones.
3. **Rotation is atomic.** `UPDATE refresh_tokens SET rotated_at = … WHERE token_hash = ? AND rotated_at IS NULL`
   and the insert of the next token run in one transaction. Two concurrent refreshes can't both succeed.
4. **Ownership on `media_files.owner_id`** (FK → `users`, `ON DELETE CASCADE`), indexed with `created_at`
   for the per-user listing.
   - SQLite can only add a nullable column, so rows that existed before migration 002 have `owner_id
NULL` until the first admin registers and adopts them.
   - Jobs and transcripts get their access rules through the media file, so they need no owner column.
5. **Lockouts live in SQL, not memory.** They survive restarts and are shared by every API process. Keying
   by normalised email (whether or not an account exists) means a lockout never reveals which emails are
   registered.
6. **First-admin race.** "Count users, then insert" runs inside a `BEGIN IMMEDIATE` transaction, so two
   simultaneous first sign-ups can't both become admin.

## Media design decisions

1. **Jobs are separate from media.**
   - A file can be transcribed more than once (new model, retry after failure), and the history is kept.
   - The user-facing media status is derived from the latest job, so it is never stored twice and can't
     drift.
2. **One transcript per job.** A re-run creates a new transcript version.
   - The API shows the newest completed transcript, or the in-progress one while a job is active.
   - Failed attempts are ignored, so a broken re-run never hides a good transcript.
3. **Segments are their own table**, not a JSON blob. This allows:
   - time-window queries (`fromMs`/`toMs`) served by the `(transcript_id, start_ms)` index;
   - appending segments chunk by chunk inside the same transaction as the job checkpoint, so the
     database never holds segments without the matching `chunks_completed` (resumability depends on
     this);
   - future features such as editing single segments, speaker labels or full-text search.
4. **Integer milliseconds** for every duration and offset. This avoids floating-point drift when chunk
   offsets are added together.
5. **UUID text primary keys.** They are safe to expose in URLs (not enumerable), generated by the
   application, and map directly to Postgres `uuid`. `transcript_segments` uses an integer autoincrement
   key because it is the high-volume table and is never addressed directly.
6. **ISO-8601 UTC text timestamps.** They sort lexicographically, which matters for the queue's
   `run_after <= now` comparison, and are readable in a SQL shell.
7. **Integrity is enforced in the database, not only in code:**
   - `CHECK` constraints on enums (`status`, `stage`, `media_kind`), on `progress` (0–1) and on
     `end_ms >= start_ms`;
   - `ON DELETE CASCADE` foreign keys, so deleting a media row removes its jobs, transcripts and segments;
   - a **partial unique index** `uq_jobs_one_active_per_media … WHERE status IN ('queued','processing')`,
     which makes duplicate concurrent jobs for one file impossible even under a race.
8. **Indexes match the access patterns:**
   - `idx_jobs_claim (status, run_after, created_at)`: the queue's "oldest runnable job" query;
   - `idx_jobs_media (media_id, created_at DESC)`: latest job per media and job history;
   - `idx_segments_timeline (transcript_id, start_ms)`: ordered reads and time-window queries;
   - `idx_media_files_created_at`: the newest-first library listing.
9. **Connection pragmas:**
   - `journal_mode=WAL`: API reads continue while the worker writes;
   - `foreign_keys=ON`: SQLite leaves this off by default;
   - `busy_timeout=5000`: wait for a lock instead of failing;
   - `synchronous=NORMAL`: durable in WAL mode and much faster.

## Moving to Postgres

The schema is deliberately portable. Changes required:

- `TEXT` UUID columns → `uuid`; ISO text timestamps → `timestamptz`; `REAL` → `double precision`.
- `INTEGER PRIMARY KEY AUTOINCREMENT` → `bigint generated always as identity`.
- The partial unique index and the `CHECK` constraints carry over as they are.
- Replace the `BEGIN IMMEDIATE` claim with
  `UPDATE … WHERE id = (SELECT id … FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`, which lets many workers
  claim jobs concurrently.
- Repositories are the only SQL-aware layer, so services, the pipeline and the API need no changes.

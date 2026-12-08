# Verbatim — Audio/Video Transcription Service

Upload audio or video, get an accurate **time-coded transcript**, and review it in a **synchronized player**:
the line being spoken is highlighted as the media plays, and clicking any line seeks to it.

Everything runs locally with open-source software. Speech recognition is done by **FFmpeg's built-in
`whisper` filter** (FFmpeg ≥ 8) running an open-source whisper.cpp model offline. No paid or cloud AI
services are used.

![Synchronized transcript](docs/screenshots/transcript-sync.png)

| Library                                  | Live processing                                | Video + captions (dark mode)              |
| ---------------------------------------- | ---------------------------------------------- | ----------------------------------------- |
| ![Library](docs/screenshots/library.png) | ![Processing](docs/screenshots/processing.png) | ![Video](docs/screenshots/video-dark.png) |

---

## Contents

1. [Features](#features)
2. [Tech stack](#tech-stack)
3. [Quick start](#quick-start)
4. [Project structure](#project-structure)
5. [API overview](#api-overview)
6. [Architecture & key decisions](#architecture--key-decisions)
7. [Performance, scalability & limits](#performance-scalability--limits)
8. [Edge cases & error handling](#edge-cases--error-handling)
9. [Testing](#testing)
10. [Assumptions](#assumptions)
11. [Known limitations](#known-limitations)
12. [Future improvements](#future-improvements)

Deeper reference docs live in [`docs/`](docs):
[architecture](docs/architecture.md) · [API reference](docs/api.md) · [database design](docs/database.md) ·
[testing & manual results](docs/testing.md) · [speech pipeline spec (JSON)](docs/ai-implementation.json)

---

## Features

**Media processing (backend)**

- Upload audio (MP3, WAV, AAC, M4A, FLAC, OGG, Opus, WMA, AIFF, AMR) and video (MP4, MOV, MKV, AVI,
  WebM, WMV, FLV, MPEG, 3GP, TS), up to 2 GB by default (configurable).
- Import files already on the server (`POST /api/media/import`). This stands in for "pull from S3" and is
  sandboxed to one directory.
- Files are validated with `ffprobe` **at upload time**, so corrupt, empty or audio-less files are rejected
  immediately with a clear error.
- Audio is extracted and normalised to 16 kHz mono PCM, with optional clean-up for poor recordings
  (high-pass filter + dynamic loudness normalisation).
- Transcription runs through FFmpeg's `whisper` filter and produces segment-level timestamps.
- **Chunked processing with checkpoints**: long files are split into chunks, and every finished chunk is
  committed atomically. Retries and crash recovery resume from the last finished chunk, and partial
  transcripts are visible while processing continues.
- **Durable job queue** in SQL: bounded concurrency, exponential-backoff retries for transient failures,
  cancellation (the FFmpeg process is killed), and recovery of interrupted jobs on restart.
- **Browser-compatible playback**: formats browsers can't play (AVI/Xvid, WMV, WMA, …) are transcoded, and
  compatible streams in the wrong container (H.264 in MKV/MOV) are remuxed without re-encoding. The original
  file is always kept.
- Exports to **SRT, WebVTT and plain text**. Segments can also be queried by time window.
- Sync **and** async transcription APIs, plus job status, progress and stage tracking.
- Health endpoint with **graceful degradation**: if FFmpeg or the model is missing, browsing and playback
  still work and the UI explains what's unavailable.

**Interface (frontend)**

- Drag-and-drop **multi-file upload queue** with per-file progress, cancel and retry, and client-side
  pre-validation. Uploads continue while you navigate.
- Library with search, pagination, live status and progress, and delete (with confirmation).
- File information: name, size, format/container, duration, codecs, sample rate, channels, resolution and
  bit rate.
- **Custom media player** (audio and video): play/pause, seek bar with buffered range, ±5 s skip, speed
  control, volume, fullscreen and caption overlay.
- **Synchronized transcript**: the active line is highlighted and auto-scrolled, click any line to seek,
  in-transcript search with match navigation, and a "follow playback" toggle that pauses when you scroll.
- Live processing view: stage stepper, progress, chunk position, partial transcript streaming in, cancel,
  and plain-language error explanations with retry.
- Keyboard shortcuts (`Space`/`K` play/pause, `←`/`→` ±5 s, `J`/`L` ±10 s, `M` mute, `C` captions,
  `F` fullscreen).
- Responsive layout (mobile → desktop), automatic dark mode and accessible markup (ARIA roles, focus
  states, reduced-motion support).

## Tech stack

| Layer          | Choice                                                                    |
| -------------- | ------------------------------------------------------------------------- |
| Backend        | Node.js 22+, TypeScript, Express 5, Zod (validation), Pino (logging)      |
| Media / speech | FFmpeg 8+ (`ffprobe`, `whisper` filter), whisper.cpp `ggml-base.en` model |
| Database       | SQLite (better-sqlite3, WAL mode) with SQL migrations                     |
| Uploads        | Multer, streaming to disk (never buffered in memory)                      |
| Frontend       | React 19, Vite, TypeScript, TanStack Query, React Router, Tailwind CSS 4  |
| Testing        | Vitest, Supertest, Testing Library                                        |

## Quick start

### Prerequisites

- **Node.js 22+** (developed on Node 24)
- **FFmpeg 8 or newer built with `--enable-whisper`**. Check with `ffmpeg -hide_banner -filters | grep whisper`.
  - Windows: `winget install Gyan.FFmpeg` (the "full" build includes whisper)
  - macOS: `brew install ffmpeg` (check the filter is listed; otherwise use a build with whisper enabled)
  - Linux: a recent static build, e.g. from https://johnvansickle.com/ffmpeg/ or your distro's FFmpeg 8 package

### Install and run

```bash
npm run setup          # installs all workspaces + downloads the speech model (~142 MB, once)
npm run dev            # API on http://localhost:4000, web app on http://localhost:5173
```

Open **http://localhost:5173** and drop in an audio or video file.

Other useful scripts:

```bash
npm test               # backend + frontend test suites
npm run typecheck      # strict TypeScript checks for both workspaces
npm run verify         # typecheck + tests
npm run build          # production builds (backend → dist/, frontend → dist/)
npm start              # run the built API
npm run models:download -- small.en   # optional: a larger, more accurate model
```

### Configuration

Copy `backend/.env.example` to `backend/.env` to override defaults. The most relevant settings:

| Variable                       | Default                     | Purpose                                                |
| ------------------------------ | --------------------------- | ------------------------------------------------------ |
| `FFMPEG_PATH` / `FFPROBE_PATH` | `ffmpeg` / `ffprobe`        | Binaries (use absolute paths if they aren't on `PATH`) |
| `WHISPER_MODEL_PATH`           | `./models/ggml-base.en.bin` | Speech model file                                      |
| `WHISPER_WINDOW_SECONDS`       | `20`                        | Audio window per inference (accuracy vs. latency)      |
| `CHUNK_SECONDS`                | `120`                       | Checkpoint / partial-result granularity                |
| `QUEUE_CONCURRENCY`            | `1`                         | Files transcribed in parallel                          |
| `JOB_MAX_ATTEMPTS`             | `3`                         | Retries for transient failures                         |
| `MAX_UPLOAD_MB`                | `2048`                      | Upload size limit                                      |
| `SYNC_MAX_DURATION_SECONDS`    | `300`                       | Longest media accepted by `?mode=sync`                 |
| `AUDIO_ENHANCE`                | `true`                      | High-pass + loudness normalisation before recognition  |
| `IMPORT_DIR`                   | `./storage/inbox`           | Directory that `POST /api/media/import` may read from  |

## Project structure

```
.
├── backend/                       Express API + processing worker (one process)
│   ├── src/
│   │   ├── config/                env parsing & validation (Zod)
│   │   ├── db/                    SQLite connection, migration runner, SQL migrations
│   │   ├── http/                  error handler, upload middleware, validation, response envelope
│   │   ├── infrastructure/
│   │   │   ├── ffmpeg/            probe · audio extraction · whisper transcription · playback transcode
│   │   │   ├── process/           safe child-process runner (timeouts, cancellation, stderr capture)
│   │   │   └── storage/           storage abstraction (local FS today, S3-ready) + temp janitor
│   │   ├── modules/
│   │   │   ├── media/             upload/import, metadata, streaming, playback planning
│   │   │   ├── transcription/     jobs, transcripts, pipeline, sanitizer, exports
│   │   │   ├── queue/             durable job queue + retry policy
│   │   │   └── health/            dependency checks / capabilities
│   │   ├── container.ts           composition root (dependency injection)
│   │   ├── app.ts                 Express app factory
│   │   └── server.ts              bootstrap, startup recovery, graceful shutdown
│   └── tests/                     unit · integration (SQLite + fakes) · e2e (real FFmpeg)
├── frontend/                      React SPA
│   └── src/
│       ├── app/                   providers, router, error boundary
│       ├── components/            UI kit, layout, shared media components, toasts
│       ├── features/              library · upload · media-detail · player · transcript
│       ├── hooks/                 data hooks (TanStack Query) + generic hooks
│       ├── lib/                   API client, types, query keys, constants
│       └── utils/                 formatting, segment search (binary search), status helpers
├── docs/                          architecture, API, database, testing, pipeline spec
└── scripts/                       dev runner, model downloader
```

## API overview

All JSON responses use one envelope: `{ "data": …, "meta"?: … }` on success and
`{ "error": { "code", "message", "details"?, "requestId" } }` on failure.

| Method   | Endpoint                        | Description                                                                       |
| -------- | ------------------------------- | --------------------------------------------------------------------------------- |
| `GET`    | `/api/health`                   | Dependency checks, capabilities, queue load, upload limits                        |
| `POST`   | `/api/media`                    | Upload (`multipart/form-data`, field `file`). `?transcribe=false` to skip         |
| `POST`   | `/api/media/import`             | Register a file from `IMPORT_DIR`: `{ "path": "calls/a.wav" }`                    |
| `GET`    | `/api/media`                    | List (`page`, `pageSize`, `search`) with latest job status                        |
| `GET`    | `/api/media/:id`                | Metadata, playback status, latest job                                             |
| `GET`    | `/api/media/:id/content`        | Stream with HTTP Range (`variant=playback                                         | original`, `download=true`) |
| `DELETE` | `/api/media/:id`                | Cancel any in-flight job, delete record and files                                 |
| `POST`   | `/api/media/:id/transcriptions` | Start transcription: `?mode=async` (202 + job) or `?mode=sync` (200 + transcript) |
| `GET`    | `/api/media/:id/transcriptions` | Job history                                                                       |
| `GET`    | `/api/media/:id/transcript`     | Segments with timestamps (`fromMs`/`toMs` window, `format=json                    | srt                         | vtt | txt`) |
| `GET`    | `/api/jobs/:id`                 | Status, stage, progress, chunk checkpoint, attempts, error                        |
| `POST`   | `/api/jobs/:id/cancel`          | Cancel a queued or running job                                                    |

Full request/response examples and error codes: **[docs/api.md](docs/api.md)**.

## Architecture & key decisions

```
            ┌──────────── React SPA (Vite) ─────────────┐
            │ upload queue · library · player · transcript │
            └───────────────┬─────────────────────────────┘
                            │ REST (polling for live status)
┌───────────────────────────▼──────────────────────────────────────────────┐
│ Express API                                                              │
│  media module ── storage provider (local FS ⇢ S3)                        │
│  transcription module ── job queue (SQL-backed, N workers)               │
│                              │                                           │
│                    TranscriptionPipeline                                 │
│   preparing_playback → extracting_audio → transcribing (chunk 1..n) → finalizing │
│        ffmpeg (remux/            ffmpeg → 16 kHz       ffmpeg -af whisper │
│        transcode)                mono WAV chunks       (whisper.cpp model)│
└──────────────────────────────┬───────────────────────────────────────────┘
                               ▼
                 SQLite: media_files · transcription_jobs · transcripts · transcript_segments
```

| Decision                                       | Why                                                                                                                                                                                                    | Trade-off                                                                                            |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| **FFmpeg `whisper` filter** for speech-to-text | Meets "transcribe using FFmpeg": one binary does decoding, resampling and recognition with no Python stack or native Node addon. whisper.cpp is the best open-source CPU engine available.             | Requires FFmpeg ≥ 8 built with whisper. Timestamps are per segment, not per word.                    |
| **Fixed 20 s inference windows** (`queue=20`)  | Measured: 3 s windows cut sentences mid-word and ran _slower_. 20 s gives sentence-level segments at ~3.8× real time. Silero VAD segmentation was tested but was ~14× slower on CPU, so it's optional. | A sentence can occasionally be split at a window boundary.                                           |
| **Normalise → chunk → transcribe**             | One decode of the source; constant memory regardless of file length; resumable checkpoints; partial results every chunk.                                                                               | Temporary disk use of ~115 MB per hour of audio.                                                     |
| **Probe at upload, not in the worker**         | Corrupt, empty or audio-less files fail fast with a 4xx, before a job exists.                                                                                                                          | Upload latency increases by one `ffprobe` call (~100 ms).                                            |
| **SQL-backed queue** instead of Redis/BullMQ   | Zero extra infrastructure; jobs survive restarts; `BEGIN IMMEDIATE` claiming is safe even across processes sharing the DB.                                                                             | Polling (2 s) instead of push. The `JobProcessor` interface makes swapping in BullMQ/SQS mechanical. |
| **SQLite**                                     | Zero-setup for reviewers; WAL lets API reads proceed during worker writes. Portable schema (UUID text keys, ISO timestamps, integer ms).                                                               | Single writer. Postgres is the production move (see [database.md](docs/database.md)).                |
| **Storage abstraction**                        | Requirement says files "will eventually come from S3". All binary I/O goes through `StorageProvider`, and keys are centralised.                                                                        | Local provider only for now.                                                                         |
| **Ports & adapters + composition root**        | Every FFmpeg adapter sits behind an interface, so tests swap in fakes: 118 fast, deterministic backend tests plus real-FFmpeg e2e tests.                                                               | Slightly more files than a monolithic service.                                                       |
| **Polling, not WebSockets/SSE**                | "Real-time status" is listed as future scope; React Query polling only while jobs are active is simple and robust.                                                                                     | Up to ~1.5 s status latency.                                                                         |

More detail, including the job state machine and sequence diagrams: **[docs/architecture.md](docs/architecture.md)**.

## Performance, scalability & limits

Measured on an Intel i7-9750H (6 cores / 12 threads, no GPU), `ggml-base.en`:

| Input                    | Wall time (end to end) | Speed vs real time | Peak memory (whisper process) |
| ------------------------ | ---------------------- | ------------------ | ----------------------------- |
| 15.7 s WAV               | ~5 s                   | ~3×                | —                             |
| 2 min 5 s MP3 (2 chunks) | ~33 s                  | **~3.8×**          | **~300 MB**                   |

**How large files are handled**

- Uploads stream straight to disk, so server memory is flat whatever the file size. The default limit is
  2 GB (`MAX_UPLOAD_MB`); the real ceiling is disk space.
- Processing memory is bounded: FFmpeg streams the source, and whisper holds one 20 s window at a time
  (~300 MB per worker), independent of file length.
- A multi-hour file is chunked (120 s by default). Each chunk commits atomically with a checkpoint, so a
  crash or transient error after hour 2 resumes at hour 2, not zero. Users see text appear progressively.
- Disk: original file + temporary 16 kHz WAV chunks (~115 MB per hour of audio, deleted when the job ends)
  - an optional playback rendition (only for formats browsers can't play).

**Throughput & concurrency**

- `QUEUE_CONCURRENCY` caps parallel jobs, because transcription is CPU-bound and oversubscribing slows
  every job. Additional files wait in the durable queue (FIFO, with backoff for retries).
- At ~3.8× real time per worker on this laptop, one worker clears ~90 hours of audio per day. Scale
  vertically (GPU: `WHISPER_USE_GPU=true` gives 10–30× real time) or horizontally (N worker processes
  sharing the queue; with Postgres, use `FOR UPDATE SKIP LOCKED`).

**Speed vs. accuracy knobs**

| Option                   | Faster ⟵ ⟶ More accurate                                                            |
| ------------------------ | ----------------------------------------------------------------------------------- |
| Model                    | `tiny.en` (75 MB) → `base.en` (142 MB, default) → `small.en` (466 MB) → `medium.en` |
| `WHISPER_WINDOW_SECONDS` | smaller = lower latency but more boundary errors; 20–30 = best context              |
| `WHISPER_VAD_MODEL_PATH` | off (default) → Silero VAD for speech-aware segmentation (slower)                   |
| `AUDIO_ENHANCE`          | helps noisy or quiet recordings at negligible cost                                  |

**Real-time / live transcription.** The pipeline already emits partial transcripts per chunk. True live
captioning would feed a stream (WebRTC/WebSocket → FFmpeg stdin) through the same filter with a short
window (~3–5 s) and push segments over SSE/WebSocket. This would need a GPU for comfortable headroom.
See [docs/architecture.md](docs/architecture.md#real-time-transcription).

**Cost & infrastructure (rough).** CPU-only: a 4–8 vCPU instance (~$0.15–0.30/h on-demand) transcribes
~3–4 hours of audio per hour per worker with `base.en`, so well under $0.10 per audio-hour, with no
per-minute API fees. GPU (e.g. a T4, ~$0.35–0.55/h) increases throughput by an order of magnitude
and enables larger models. Production also needs object storage (S3), Postgres, a queue (SQS/Redis) and
autoscaled workers based on queue depth.

## Edge cases & error handling

| Scenario                            | Behaviour                                                                                                                |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Unsupported format (`.txt`, `.exe`) | Rejected client-side, and server returns `415 UNSUPPORTED_FORMAT` before writing the file                                |
| Corrupt / random bytes / empty file | `422 MEDIA_CORRUPTED` at upload (ffprobe validation); nothing stored                                                     |
| Truncated / incomplete file         | Whatever FFmpeg can decode is transcribed; undecodable input fails permanently (`MEDIA_CORRUPTED`, no pointless retries) |
| Video without an audio track        | `422 NO_AUDIO_STREAM`                                                                                                    |
| Music / silence / tones             | Whisper's sound annotations (`[BLANK_AUDIO]`, `(eerie music)`, `♪`) are stripped, giving "No speech detected"            |
| Poor audio quality                  | Optional high-pass + loudness normalisation; repeated-phrase hallucination loops are dropped                             |
| Very long files (hours)             | Chunked, checkpointed, resumable; progress and partial transcript shown; per-process timeout                             |
| Network interruption during upload  | Partial file discarded (`UPLOAD_INTERRUPTED`); UI shows retry; stale partial uploads swept at startup                    |
| Transient processing failure        | Retried with exponential backoff and jitter (3 attempts), resuming from the checkpoint                                   |
| Server crash / restart mid-job      | Job re-queued on startup and resumes from the last chunk                                                                 |
| FFmpeg or model missing             | API stays up (`/api/health` = `degraded`); UI banner explains; jobs fail with `FFMPEG_UNAVAILABLE` / `MODEL_UNAVAILABLE` |
| Browser can't play the format       | Transcoded/remuxed rendition; if that fails, the transcript is still produced and the original is downloadable           |
| Duplicate transcription request     | `409 CONFLICT` (enforced by a partial unique index in the DB)                                                            |
| Delete during processing            | Job cancelled, FFmpeg killed, files and temp workspace removed                                                           |
| Path traversal on import            | `400 VALIDATION_ERROR`; only paths inside `IMPORT_DIR` are accepted                                                      |

## Testing

```bash
npm test
```

- **Backend: 118 tests.** Unit tests (parsers, sanitizer, formatters, playback planner, retry policy,
  config); integration tests on a real SQLite schema with fake FFmpeg adapters (job repository, queue
  retries/resume/cancel/crash-recovery, the full REST API via Supertest); and **e2e tests against real
  FFmpeg/whisper** (auto-skipped if FFmpeg isn't installed).
- **Frontend: 42 tests.** Binary-search segment sync, formatting, API client error mapping, upload
  validation, and component tests for the transcript panel (highlighting, click-to-seek, search), the
  processing card and the media table.
- **Manual scenarios and observed results:** [docs/testing.md](docs/testing.md).

## Assumptions

- **"Generate transcriptions using FFmpeg"** is satisfied by FFmpeg's native `whisper` filter. Speech
  recognition always needs a trained model, so the open-source whisper.cpp model is downloaded once and
  run fully offline. This is "local processing", not a paid AI service.
- English is the target language (`*.en` models are faster and more accurate for English). Other
  languages work by switching to a multilingual model and `WHISPER_LANGUAGE`.
- "Files will eventually come from S3" means binary storage must be swappable. It is abstracted behind
  `StorageProvider`, and the import endpoint simulates pulling from a bucket.
- Single-tenant local deployment: no authentication or user accounts (explicitly out of scope).
- Segment-level timestamps (a sentence or phrase) are sufficient for synchronized highlighting.
- Real-time status updates are "future scope", so polling is used.

## Known limitations

- Timestamps are per segment; there's no word-level karaoke highlighting (the FFmpeg filter doesn't expose
  token timestamps).
- Fixed inference windows can occasionally split a sentence across two segments.
- No speaker diarization ("who said what").
- SQLite allows one writer at a time, which is fine for one node but not for a fleet of workers.
- Uploads aren't resumable: an interrupted 2 GB upload restarts from zero (the server cleans up the partial
  file).
- Status updates use polling (≤ 1.5 s latency), not push.
- No authentication, rate limiting or multi-tenancy.
- Very long transcripts (tens of thousands of segments) render as one list. `content-visibility` keeps it
  smooth, but true virtualization would be better.

## Future improvements

- **Scale-out:** Postgres + `SKIP LOCKED` (or BullMQ/SQS) with stateless worker processes; S3 storage with
  pre-signed upload/playback URLs; autoscaling on queue depth.
- **Resumable uploads** (tus or S3 multipart) for multi-GB files on flaky networks.
- **Push updates** over Server-Sent Events from the queue's `settled`/progress events.
- **Parallel chunk transcription** across workers for a single long file (chunks are already independent).
- **Word-level timestamps and diarization** via whisper.cpp directly or a pyannote sidecar.
- **Live transcription** of microphone and stream input with a short-window pipeline.
- Editable transcripts (corrections that keep timing), speaker labels, and full-text search across the
  library (SQLite FTS5 / Postgres `tsvector`).
- Auth, per-user quotas, rate limiting, audit logs; Docker Compose for one-command setup; CI pipeline.

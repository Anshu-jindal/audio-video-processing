# Architecture

This document explains how Verbatim is put together and why. For setup, see the [README](../README.md).

## 1. Components

```
frontend (React SPA)  ──REST──▶  backend (Express API + in-process worker pool)
                                   ├── SQLite (metadata, jobs, transcripts, segments)
                                   ├── StorageProvider (local filesystem; S3-ready)
                                   └── FFmpeg / ffprobe child processes (whisper filter + model)
```

The backend runs as a single Node.js process with two roles:

- **API.** Validates input, stores files, creates jobs, and serves metadata, transcripts and media streams.
- **Worker pool.** A `JobQueue` claims jobs from SQL and runs the `TranscriptionPipeline`. Up to
  `QUEUE_CONCURRENCY` jobs run at once.

The two roles only communicate through the database. Splitting them into separate processes later (an API
tier plus worker tier) therefore needs no code changes, only a second entry point that calls `queue.start()`
without `app.listen()`.

### Backend layering

| Layer          | Folder                                                                                       | Responsibility                                                                      |
| -------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| HTTP           | `src/http`, `*.controller.ts`, `*.routes.ts`                                                 | Parse/validate requests (Zod), map errors to the response envelope                  |
| Services       | `*.service.ts`                                                                               | Use cases: ingest, request transcription, sync wait, export, delete                 |
| Domain logic   | `playback-planner.ts`, `segment-sanitizer.ts`, `transcript-formatters.ts`, `retry-policy.ts` | Pure functions, unit-tested directly                                                |
| Persistence    | `*.repository.ts`                                                                            | All SQL. Rows are mapped to typed domain objects; nothing above this layer sees SQL |
| Infrastructure | `src/infrastructure`                                                                         | FFmpeg adapters, process runner, storage provider                                   |
| Composition    | `container.ts`                                                                               | The only place that instantiates concrete classes (dependency injection)            |

Each FFmpeg adapter implements a small interface (`MediaProber`, `AudioExtractor`, `Transcriber`,
`PlaybackPreparer`). Integration tests inject fakes through `createContainer(config, logger, overrides)`.

## 2. Request flows

### Upload

```
client ──multipart──▶ multer (streams to storage/tmp/uploads, extension allow-list, size limit)
       ▶ MediaService.ingestUpload
           ├─ ffprobe  ── corrupt / empty / no audio → 4xx, temp file deleted
           ├─ storage.moveIn(tmp → <id>/original.<ext>)
           └─ INSERT media_files
       ▶ TranscriptionService.requestTranscription → INSERT transcription_jobs (queued) → queue.notify()
◀── 201 { media, latestJob }
```

### Processing (worker)

```
claimNext()   BEGIN IMMEDIATE; pick oldest queued job with run_after <= now; mark processing; attempts++
pipeline.run(job, abortSignal)
  1. preparing_playback   planPlayback(media) → null | remux | transcode → <id>/playback.mp4|m4a
                          (failure here is logged and ignored: graceful degradation)
  2. extracting_audio     ffmpeg -i src -map 0:a:0 [-af highpass,dynaudnorm] -ac 1 -ar 16000
                          -f segment -segment_time CHUNK → chunk_00000.wav … + chunks.csv
                          (reused if the workspace survived a previous attempt)
  3. transcribing         for each chunk ≥ chunks_completed:
                             ffmpeg -i chunk.wav -af whisper=model=…:queue=20:format=json:destination=…
                             parse JSON lines → sanitize → offset by chunk start
                             TRANSACTION { insert segments; chunks_completed++ ; progress }
  4. finalizing           TRANSACTION { transcript summary (full text, counts); job → completed }
cleanup                   delete temp workspace when the job reaches a terminal state
```

### Job state machine

```
           ┌──────────── retryable error & attempts < max (backoff) ───────────┐
           ▼                                                                    │
queued ──claim──▶ processing ──success──▶ completed                             │
  │                   │ ├────────────────────────────────────────────────────────┘
  │                   │ └── non-retryable error / attempts exhausted ──▶ failed
  └──── cancel ───────┴── cancel (AbortController kills FFmpeg) ──────▶ cancelled

crash/restart: processing ──startup──▶ queued (resumes from chunk checkpoint)
```

Every transition is a guarded `UPDATE … WHERE status = <expected>`. A late write therefore can't
overwrite a newer state. For example, a job that finishes a moment after the user cancels it stays
cancelled.

Errors are classified at the adapter boundary (`classifyFfmpegError`):

- **Permanent** (`MEDIA_CORRUPTED`, `NO_AUDIO_STREAM`, `MODEL_UNAVAILABLE`): fail immediately.
- **Transient** (non-zero exits, timeouts, unknown errors): retried with exponential backoff
  (base × 2ⁿ⁻¹, ±20 % jitter, capped at 10 min).

## 3. Speech recognition details

- **Engine:** FFmpeg's `whisper` audio filter, which wraps whisper.cpp. Settings are in
  [`ai-implementation.json`](ai-implementation.json).
- **Escaping:** filter option values are escaped at two levels (option and filtergraph). Without this,
  Windows paths such as `C:\…` break the filter graph (`filter-escape.ts`).
- **Window size:** measured on the same 15.7 s clip:

  | `queue` (window)     | Wall time  | Result                                                           |
  | -------------------- | ---------- | ---------------------------------------------------------------- |
  | 3 s (filter default) | 20.6 s     | Sentences cut mid-phrase ("…verify the results. / that speech…") |
  | **20 s (chosen)**    | **12.8 s** | Clean sentence-level segments                                    |
  | 20 s + Silero VAD    | 177.9 s    | Same text; far slower on CPU, so VAD is optional                 |

- **Chunk size (120 s)** is a multiple of the window, so chunk cuts line up with cuts whisper makes anyway.
  Each chunk reloads the model (about 0.3 s), which is negligible compared with about 30 s of inference.
- **Post-processing:** whisper's non-speech annotations (`[BLANK_AUDIO]`, `(music)`, `*sigh*`, `♪`) are
  stripped. Consecutive duplicate lines (hallucination loops) are dropped, including across chunk
  boundaries. Timestamps are clamped to the chunk.

## 4. Frontend architecture

- **Feature folders:** `library` (with `upload`), `media-detail`, `player` and `transcript`. Shared code
  lives in `components/ui` (design-system primitives), `components/layout` and `components/media`.
- **Server state:** TanStack Query. Polling is enabled only while something is active. List and detail
  pages poll every 1.5 s, and partial transcripts every 3 s. A status transition to a terminal state
  invalidates the transcript query.
- **Upload queue:** a reducer-based state machine (`pending → uploading → verifying → done | error |
cancelled`). It is mounted above the router so uploads survive navigation. XHR provides progress
  events, at most two uploads run in parallel, and a `beforeunload` guard protects in-flight uploads.
- **Sync engine:**
  - `useMediaPlayer` samples `currentTime` on animation frames (throttled to 20 Hz), because `timeupdate`
    fires only about 4 times a second.
  - `findActiveSegmentIndex` is an O(log n) binary search.
  - Rows are memoised, so only the rows whose active or past flag changes re-render.
  - `content-visibility: auto` skips layout for off-screen rows.
- **Auto-follow:** the active row stays centred. Genuine user scrolling (wheel or touch) pauses following
  and shows a "Follow playback" button.
- **Theming:** semantic CSS variables (`--surface`, `--fg-muted`, …) are mapped into Tailwind's theme, so
  dark mode needs no `dark:` variants.

## 5. Real-time transcription

The current design is near-real-time: text appears chunk by chunk while a file is processed. True live
captioning would work like this:

1. The browser captures audio (MediaRecorder or WebRTC) and streams Opus frames over a WebSocket.
2. The server pipes the frames into a long-lived `ffmpeg -i pipe:0 -af whisper=queue=3:destination=…`
   process. The filter's output can be tailed, or written to a pipe with a custom AVIO destination.
3. New segments are pushed back over the same socket or over SSE, and persisted as they arrive.

The main constraint is latency versus accuracy. Short windows (3–5 s) give quick captions but less
context. A common approach is to emit provisional text from short windows and replace it with a corrected
pass over a longer window. CPU-only `base.en` can keep up with one live stream, but a GPU is needed for
headroom or for multiple streams.

## 6. Scaling path

| Concern    | Today                                 | Production                                                                                             |
| ---------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Storage    | Local disk via `LocalStorageProvider` | `S3StorageProvider`: pre-signed multipart uploads, pre-signed GET for playback, local cache for FFmpeg |
| Database   | SQLite (WAL)                          | Postgres; same schema; claim with `SELECT … FOR UPDATE SKIP LOCKED`                                    |
| Queue      | SQL polling in-process                | Keep SQL, or move to BullMQ/SQS behind the same `JobProcessor` interface                               |
| Workers    | In the API process                    | Separate autoscaled worker deployment (CPU or GPU nodes), scaled on queue depth                        |
| Long files | Sequential chunks                     | Fan chunks out to multiple workers; merge by offset (chunks are already independent)                   |
| Status     | Polling                               | SSE fed by queue events                                                                                |

# Testing

## Automated tests

```bash
npm test                         # everything
npm test -w backend              # backend only
npm test -w frontend             # frontend only
```

### Backend (Vitest + Supertest)

| Suite                                      | What it covers                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit/media-prober.test.ts`          | ffprobe JSON → metadata. Album art isn't treated as video; garbage, no-audio and malformed input are rejected                                                                                                                                                                                                                         |
| `tests/unit/ffmpeg-parsers.test.ts`        | Two-level filter escaping (Windows paths), segment-list CSV, progress lines, whisper JSON Lines (including truncated lines), playback argument building                                                                                                                                                                               |
| `tests/unit/segment-sanitizer.test.ts`     | Sound-annotation stripping, hallucination-loop removal, chunk offset and clamping, de-duplication across chunk boundaries                                                                                                                                                                                                             |
| `tests/unit/transcript-formatters.test.ts` | SRT, WebVTT and TXT output, including timestamp formatting past one hour                                                                                                                                                                                                                                                              |
| `tests/unit/playback-planner.test.ts`      | Direct play vs. remux vs. transcode decisions per container and codec                                                                                                                                                                                                                                                                 |
| `tests/unit/misc.test.ts`                  | Retry backoff (exponential, capped, jitter bounds), progress weighting and throttling, path-traversal guard, env validation                                                                                                                                                                                                           |
| `tests/integration/job-repository.test.ts` | Against real SQLite: claiming, backoff scheduling, one-active-job constraint, guarded transitions, crash re-queue, cascades                                                                                                                                                                                                           |
| `tests/integration/processing.test.ts`     | Queue + pipeline: chunked transcription with offsets, **retry resuming from the checkpoint** (no re-extraction), permanent vs. transient failures, max attempts, **cancellation kills work and cleans the workspace**, playback conversion and its graceful-degradation path, **resume after simulated crash**                        |
| `tests/integration/api.test.ts`            | Full REST surface: upload (201, 415, 422, 400, 413, UTF-8 names), import (and path traversal), listing (pagination, search, validation), HTTP Range streaming, converted renditions, async and sync transcription, 409 conflicts, time-window filtering, SRT/VTT export, cancel, job history, delete-while-processing, error envelope |
| `tests/e2e/ffmpeg-adapters.e2e.test.ts`    | **Real ffprobe/ffmpeg/whisper** on generated media: probing, corruption detection, 16 kHz mono chunk extraction tiling the timeline, AVI → H.264/AAC transcode, health checks, a whisper run. Skipped automatically if FFmpeg isn't installed                                                                                         |

Integration tests use an in-memory SQLite database, a temporary storage directory, and fake FFmpeg
adapters injected through the composition root. This keeps them fast (the whole suite runs in about 6 s)
and deterministic, while the e2e suite covers the real binaries.

### Frontend (Vitest + Testing Library)

| Suite                                                   | What it covers                                                                                                                                     |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `utils/segments.test.ts`                                | Binary-search active segment (boundaries, gaps, 50,000 segments), search matching, highlight splitting with regex escaping                         |
| `utils/format.test.ts`                                  | Bytes, clock, durations, relative time, bit rate, sample rate, channels                                                                            |
| `utils/media-status.test.ts`                            | Status and progress descriptions, friendly error explanations                                                                                      |
| `lib/api/http-client.test.ts`                           | Envelope unwrapping, JSON bodies, ApiError mapping, network errors, 204 responses                                                                  |
| `features/library/upload/upload-validation.test.ts`     | Client-side pre-flight validation                                                                                                                  |
| `features/transcript/transcript-panel.test.tsx`         | Segment rendering, **active-line highlight from playback time**, **click-to-seek**, search with match navigation, live/partial state, empty states |
| `features/media-detail/processing-status-card.test.tsx` | Progress, chunk position, cancel, failure explanation, retry                                                                                       |
| `features/library/media-table/media-table.test.tsx`     | Rows, links, status and progress, delete via the actions menu                                                                                      |

## Manual test scenarios and results

Run against the real stack: FFmpeg 9.1 (gyan.dev full build), `ggml-base.en`, Windows 11,
i7-9750H. Sample media was generated with Windows text-to-speech and FFmpeg `lavfi` sources.

| #   | Scenario                                           | Expected                                             | Observed                                                                                                                   |
| --- | -------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1   | 15.7 s TTS speech, WAV                             | Accurate transcript, sentence segments               | ✅ 4 segments, word-perfect, done in ~5 s                                                                                  |
| 2   | Same speech as FLAC                                | Same transcript                                      | ✅ identical text                                                                                                          |
| 3   | AVI (MPEG-4 Part 2 + MP3)                          | Transcoded preview + transcript                      | ✅ `playback.mp4` (H.264/AAC), transcript correct                                                                          |
| 4   | MKV (H.264 + AAC)                                  | Remux without re-encoding                            | ✅ converted rendition, transcript correct                                                                                 |
| 5   | 2 min 5 s MP3 (speech looped)                      | Chunked (2 chunks), progress, partial results        | ✅ 32 segments, ~33 s, peak ~300 MB per whisper process                                                                    |
| 6   | Speech mixed with pink noise                       | Still transcribed                                    | ✅ 4 segments, text intact                                                                                                 |
| 7   | Pure 440 Hz tone                                   | "No speech detected"                                 | ✅ 0 segments. Whisper emitted `(eerie music)`, which the sanitizer now strips (this case found a bug that was then fixed) |
| 8   | Random bytes named `.mp3`                          | Rejected at upload                                   | ✅ `422 MEDIA_CORRUPTED`, nothing stored                                                                                   |
| 9   | Empty `.wav`                                       | Rejected                                             | ✅ `422 MEDIA_CORRUPTED` ("The file is empty")                                                                             |
| 10  | First 50 KB of a video, renamed `.mp4`             | Transcribe what is decodable                         | ✅ completed with the decodable fragment ("Hello")                                                                         |
| 11  | Video with no audio track                          | Rejected                                             | ✅ `422 NO_AUDIO_STREAM`                                                                                                   |
| 12  | `notes.txt`                                        | Rejected                                             | ✅ `415 UNSUPPORTED_FORMAT` (and blocked client-side)                                                                      |
| 13  | `POST /api/media/import` with `../../package.json` | Blocked                                              | ✅ `400 VALIDATION_ERROR`                                                                                                  |
| 14  | HTTP Range request on content                      | 206 with Content-Range                               | ✅ `206`, `Content-Range: bytes 0-99/313488`                                                                               |
| 15  | UI: click transcript line                          | Player seeks and plays, line highlighted             | ✅                                                                                                                         |
| 16  | UI: scroll transcript during playback              | Auto-follow pauses, "Follow playback" button appears | ✅                                                                                                                         |
| 17  | UI: responsive (500 px) and dark mode              | Usable layout, theme follows the OS                  | ✅ (screenshots in `docs/screenshots`)                                                                                     |

## Benchmarks

| Configuration                           | Clip   | Wall time                                      |
| --------------------------------------- | ------ | ---------------------------------------------- |
| whisper `queue=3` (default)             | 15.7 s | 20.6 s, and sentences split mid-phrase         |
| whisper `queue=20` (chosen)             | 15.7 s | 12.8 s (raw ffmpeg call, including model load) |
| whisper `queue=20` + Silero VAD         | 15.7 s | 177.9 s                                        |
| Full pipeline, `queue=20`, 120 s chunks | 125 s  | ~33 s (≈3.8× faster than real time)            |

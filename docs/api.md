# API Reference

The API is served at `http://localhost:4000` (the Vite dev server proxies `/api`).

## Conventions

- **Success:** `{ "data": <payload>, "meta"?: { … } }`
- **Error:** `{ "error": { "code": "STRING_CODE", "message": "Human readable", "details"?: {…}, "requestId": "uuid" } }`
- Every response carries an `X-Request-Id` header. Send your own `X-Request-Id` to correlate logs.
- IDs are UUIDs. Times are ISO-8601 UTC. Durations and offsets are integer **milliseconds**.
- **Authentication:** every endpoint except `GET /api/health`, `GET /api/auth/config`, `POST /api/auth/register`,
  `POST /api/auth/login`, `POST /api/auth/refresh` and `POST /api/auth/logout` requires
  `Authorization: Bearer <accessToken>`.
  - `GET /api/media/:id/content` and `GET /api/media/:id/transcript` also accept `?token=<mediaToken>`, using
    the signed links the media object returns.
- **Authorization:** media, jobs and transcripts belonging to another user respond **404** (never 403), unless
  the caller is an admin. Admin-only routes respond **403** to regular users.

### Error codes

| HTTP | Code                      | When                                                                                    |
| ---- | ------------------------- | --------------------------------------------------------------------------------------- |
| 400  | `VALIDATION_ERROR`        | Bad params, query or body (`details.fields[]` lists each problem)                       |
| 400  | `FILE_REQUIRED`           | Multipart request without a `file` field                                                |
| 400  | `UPLOAD_INTERRUPTED`      | Client disconnected mid-upload                                                          |
| 404  | `NOT_FOUND`               | Unknown media, job, transcript or route                                                 |
| 409  | `CONFLICT`                | A job is already active for this media (`details.jobId`), or the job is not cancellable |
| 413  | `FILE_TOO_LARGE`          | Exceeds `MAX_UPLOAD_MB`                                                                 |
| 415  | `UNSUPPORTED_FORMAT`      | Extension not in the allow-list                                                         |
| 422  | `MEDIA_CORRUPTED`         | ffprobe or FFmpeg can't decode the file (including empty files)                         |
| 422  | `NO_AUDIO_STREAM`         | File has no audio track                                                                 |
| 422  | `MEDIA_TOO_LONG_FOR_SYNC` | `mode=sync` requested for media longer than `SYNC_MAX_DURATION_SECONDS`                 |
| 422  | `TRANSCRIPTION_FAILED`    | Sync transcription ended in failure (`details.jobId`, `details.errorCode`)              |
| 504  | `SYNC_TIMEOUT`            | Sync wait exceeded; the job keeps running (`details.jobId`)                             |
| 500  | `INTERNAL_ERROR`          | Unexpected bug (logged with the request id)                                             |

Job-level error codes (in `job.error.code`) also include `PROCESS_TIMEOUT`, `JOB_CANCELLED`,
`FFMPEG_UNAVAILABLE` and `MODEL_UNAVAILABLE`.

**Authentication error codes**

| HTTP | Code                               | When                                                                                                   |
| ---- | ---------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 401  | `UNAUTHENTICATED`                  | No token, or a malformed `Authorization` header                                                        |
| 401  | `TOKEN_EXPIRED`                    | The access token expired; call `/api/auth/refresh` and retry                                           |
| 401  | `INVALID_TOKEN`                    | Bad signature, wrong audience/issuer/algorithm, or an unknown refresh token                            |
| 401  | `SESSION_REVOKED`                  | The session was signed out, revoked, expired, its user disabled, or a refresh-token reuse was detected |
| 401  | `INVALID_CREDENTIALS`              | Wrong email or password (identical for unknown emails)                                                 |
| 403  | `ACCOUNT_DISABLED`                 | Correct password, but the account is disabled                                                          |
| 403  | `FORBIDDEN`                        | The authenticated user lacks the required role                                                         |
| 403  | `SIGNUP_DISABLED`                  | An admin has closed registration                                                                       |
| 403  | `UNTRUSTED_ORIGIN`                 | A cookie-authenticated request came from a foreign `Origin` (CSRF guard)                               |
| 409  | `EMAIL_TAKEN`                      | Registration with an existing email                                                                    |
| 409  | `CONFLICT` (`details.retry: true`) | Two refreshes with the same cookie raced; retry once                                                   |
| 429  | `ACCOUNT_LOCKED`                   | Too many failed sign-ins (`details.retryAfterSeconds`)                                                 |
| 429  | `RATE_LIMITED`                     | Per-IP limit hit (`Retry-After` header)                                                                |

---

## Authentication

Access tokens are returned in response bodies; the refresh token is only ever set as a cookie:

```
Set-Cookie: verbatim_rt=<opaque>; Path=/api/auth; HttpOnly; SameSite=Strict; Expires=…   (+ Secure in production)
```

### `POST /api/auth/register`

```json
{ "name": "Ada Lovelace", "email": "ada@example.com", "password": "analytical engine 1843" }
```

`201` with the session body below. The first account created becomes `admin`. Passwords must be 10–128
characters, must not be a common password, and must not contain the email's local part.

### `POST /api/auth/login`

```json
{ "email": "ada@example.com", "password": "analytical engine 1843" }
```

```json
{
  "data": {
    "user": {
      "id": "…",
      "email": "ada@example.com",
      "name": "Ada Lovelace",
      "role": "admin",
      "status": "active",
      "lastLoginAt": "…",
      "createdAt": "…"
    },
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9…",
    "tokenType": "Bearer",
    "expiresAt": "2026-12-09T12:15:00.000Z"
  }
}
```

### `POST /api/auth/refresh`

Requires no body. The browser sends the cookie automatically. Returns the same body as login and sets a
**rotated** cookie. Presenting an already-used refresh token revokes the session (`401 SESSION_REVOKED`).

### `POST /api/auth/logout`

Revokes the session identified by the cookie and/or bearer token and clears the cookie. Always `204`.

### Account

| Method   | Endpoint                           | Body                                             | Response                                                                                |
| -------- | ---------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `GET`    | `/api/auth/me`                     | —                                                | User                                                                                    |
| `PATCH`  | `/api/auth/me`                     | `{ "name": "…" }`                                | User                                                                                    |
| `POST`   | `/api/auth/password`               | `{ "currentPassword": "…", "newPassword": "…" }` | `204`; all _other_ sessions are revoked                                                 |
| `GET`    | `/api/auth/sessions`               | —                                                | `[{ id, current, device, ipAddress, createdAt, lastUsedAt, expiresAt }]`                |
| `DELETE` | `/api/auth/sessions/:id`           | —                                                | `204` (`404` if it isn't yours)                                                         |
| `POST`   | `/api/auth/sessions/revoke-others` | —                                                | `{ "revoked": 2 }`                                                                      |
| `GET`    | `/api/auth/config`                 | —                                                | `{ "signupEnabled": true, "password": { "minLength": 10, "maxLength": 128 } }` (public) |

### Admin (role `admin`)

| Method          | Endpoint                               | Body                                                                | Notes                                                                                                     |
| --------------- | -------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `GET`           | `/api/admin/users`                     | —                                                                   | Users plus `mediaCount` and `activeSessionCount`                                                          |
| `PATCH`         | `/api/admin/users/:id`                 | `{ "role"?: "admin" \| "user", "status"?: "active" \| "disabled" }` | Can't change yourself (`403`); can't remove the last active admin (`409`). Disabling revokes all sessions |
| `POST`          | `/api/admin/users/:id/revoke-sessions` | —                                                                   | `{ "revoked": n }`                                                                                        |
| `GET` / `PATCH` | `/api/admin/settings`                  | `{ "signupEnabled": boolean }`                                      |                                                                                                           |

---

## Health

### `GET /api/health`

```json
{
  "data": {
    "status": "ok",
    "capabilities": { "upload": true, "transcription": true },
    "checks": {
      "database": { "ok": true, "detail": "connected" },
      "ffmpeg": { "ok": true, "detail": "ffmpeg version 9.1-full_build…" },
      "ffprobe": { "ok": true, "detail": "ffprobe version 9.1…" },
      "whisperFilter": { "ok": true, "detail": "whisper filter available" },
      "model": { "ok": true, "detail": "/…/models/ggml-base.en.bin" }
    },
    "queue": { "running": 0, "concurrency": 1 },
    "limits": {
      "maxUploadBytes": 2147483648,
      "syncMaxDurationMs": 300000,
      "supportedExtensions": { "audio": ["mp3", "wav", "…"], "video": ["mp4", "mov", "…"] }
    }
  }
}
```

The endpoint always returns `200` while the process is running. `status: "degraded"` means one or more
dependencies are missing; uploads and playback may still work.

---

## Media

### Media object

```json
{
  "id": "5b131e99-911e-4be1-91c3-54b2e7863f31",
  "name": "speech.wav",
  "source": "upload",
  "kind": "audio",
  "extension": "wav",
  "mimeType": "audio/wav",
  "sizeBytes": 691836,
  "durationMs": 15687,
  "format": {
    "container": "wav",
    "bitRate": 352823,
    "audioCodec": "pcm_s16le",
    "sampleRate": 22050,
    "channels": 1,
    "videoCodec": null,
    "width": null,
    "height": null
  },
  "owner": { "id": "…", "name": "Ada Lovelace", "email": "ada@example.com" },
  "playback": {
    "url": "/api/media/5b13…/content?token=eyJ…",
    "originalUrl": "/api/media/5b13…/content?variant=original&token=eyJ…",
    "status": "ready",
    "converted": false
  },
  "links": {
    "stream": "/api/media/5b13…/content?token=eyJ…",
    "original": "/api/media/5b13…/content?variant=original&token=eyJ…",
    "download": "/api/media/5b13…/content?variant=original&download=true&token=eyJ…",
    "transcript": { "srt": "…", "vtt": "…", "txt": "…" },
    "expiresAt": "2026-12-09T18:00:00.000Z"
  },
  "status": "completed",
  "latestJob": { "…": "Job object (see below)" },
  "createdAt": "2026-12-08T10:12:11.191Z",
  "updatedAt": "2026-12-08T10:12:11.191Z"
}
```

- `status` is one of `idle`, `queued`, `processing`, `completed`, `failed` or `cancelled`. It is derived
  from the latest job.
- `playback.status` is one of:
  - `ready`: `playback.url` is playable now.
  - `pending`: a browser-compatible copy is being produced.
  - `unavailable`: offer the original file as a download instead.

### `POST /api/media` — upload

`multipart/form-data` with a `file` field. Pass `?transcribe=false` to store the file without starting a
transcription (the default is `true`).

```bash
curl -F "file=@interview.mp4" http://localhost:4000/api/media
```

Returns `201 Created` with a `Location: /api/media/:id` header and the Media object (`latestJob` is the
queued job).

### `POST /api/media/import` — register a server-side file

```bash
curl -X POST http://localhost:4000/api/media/import \
  -H "Content-Type: application/json" \
  -d '{ "path": "calls/2026-01-02.wav", "transcribe": true }'
```

`path` is relative to `IMPORT_DIR`. Paths outside it are rejected (`400`). The file is copied into storage.
Returns `201` with the Media object.

### `GET /api/media`

| Query      | Default | Notes                                                         |
| ---------- | ------- | ------------------------------------------------------------- |
| `page`     | 1       | ≥ 1                                                           |
| `pageSize` | 20      | 1–100                                                         |
| `search`   | —       | Case-insensitive substring match on the file name             |
| `scope`    | `mine`  | `all` lists every user's files (admins only; `403` otherwise) |

```json
{ "data": [{ "…": "Media" }], "meta": { "page": 1, "pageSize": 20, "total": 3, "totalPages": 1 } }
```

Results are sorted newest first.

### `GET /api/media/:id`

Returns the Media object.

### `GET /api/media/:id/content`

Streams the file with **HTTP Range** support (`206 Partial Content`), which `<video>`/`<audio>` seeking
needs.

| Query      | Default    | Notes                                                                                                                       |
| ---------- | ---------- | --------------------------------------------------------------------------------------------------------------------------- |
| `variant`  | `playback` | `playback` serves the converted rendition if one exists, otherwise the original. `original` always serves the uploaded file |
| `download` | `false`    | `true` adds `Content-Disposition: attachment`                                                                               |

### `DELETE /api/media/:id`

Cancels any active job (and waits for FFmpeg to exit), deletes the database rows (cascading to jobs,
transcripts and segments) and removes all stored files. Returns `204`.

---

## Transcription

### Job object

```json
{
  "id": "5d5fa77f-…",
  "mediaId": "5b131e99-…",
  "status": "processing",
  "stage": "transcribing",
  "progress": 0.445,
  "attempts": 1,
  "maxAttempts": 3,
  "chunks": { "total": 6, "completed": 2 },
  "model": "ggml-base.en",
  "language": "en",
  "error": null,
  "startedAt": "…",
  "finishedAt": null,
  "createdAt": "…",
  "updatedAt": "…"
}
```

- `stage` is one of `preparing_playback`, `extracting_audio`, `transcribing` or `finalizing`.
- `progress` is a fraction from 0 to 1 across all stages.

### `POST /api/media/:id/transcriptions`

| Query                  | Behaviour                                                                                                                                                                                                  |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode=async` (default) | `202 Accepted`, `Location: /api/jobs/:jobId`, Job object. Poll the job or media endpoint                                                                                                                   |
| `mode=sync`            | Blocks until the job finishes, then returns `200` with the Transcript object. Only allowed for media up to `SYNC_MAX_DURATION_SECONDS`. Returns `504 SYNC_TIMEOUT` if the wait expires (the job continues) |

Returns `409 CONFLICT` if a job is already queued or processing for this media.

### `GET /api/media/:id/transcriptions`

Returns the job history for the media, newest first.

### `GET /api/jobs/:jobId`

Returns the Job object. Use it to poll status.

### `POST /api/jobs/:jobId/cancel`

Cancels a queued or running job (running FFmpeg processes are killed). Returns the updated Job object, or
`409` if the job has already finished.

### `GET /api/media/:id/transcript`

Returns the current transcript.

- While a job is running, this is the **partial** transcript, which grows chunk by chunk.
- Otherwise it is the latest completed transcript.
- Failed re-runs never replace a good transcript.

| Query            | Notes                                                                  |
| ---------------- | ---------------------------------------------------------------------- |
| `format`         | `json` (default), `srt`, `vtt` or `txt`                                |
| `fromMs`, `toMs` | Return only segments overlapping this window (JSON only)               |
| `download`       | `true` adds `Content-Disposition: attachment; filename="<name>.<ext>"` |

```json
{
  "data": {
    "id": "627619e9-…",
    "mediaId": "5b131e99-…",
    "jobId": "5d5fa77f-…",
    "status": "completed",
    "isPartial": false,
    "language": "en",
    "model": "ggml-base.en",
    "segmentCount": 4,
    "wordCount": 40,
    "createdAt": "…",
    "completedAt": "…",
    "segments": [
      {
        "id": 0,
        "startMs": 0,
        "endMs": 3600,
        "text": "Hello and welcome to the Transcription Service demo."
      },
      {
        "id": 1,
        "startMs": 3600,
        "endMs": 8720,
        "text": "This is a short recording used to verify that speech is converted into text."
      }
    ]
  }
}
```

The SRT export of the same transcript:

```
1
00:00:00,000 --> 00:00:03,600
Hello and welcome to the Transcription Service demo.
```

Returns `404` if no transcript exists yet.

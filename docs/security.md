# Authentication & Security

This document explains how authentication and authorization work, and why each decision
was made. The code lives in `backend/src/modules/auth`, `backend/src/modules/admin`,
`backend/src/http/middleware` and `frontend/src/lib/auth`.

## 1. Overview

```
                 POST /api/auth/login  { email, password }
 Browser ────────────────────────────────────────────────▶ API
         ◀──────────────────────────────────────────────── 200 { accessToken (JWT, 15 min) }
                                                             Set-Cookie: verbatim_rt=<opaque>
                                                               HttpOnly; SameSite=Strict; Path=/api/auth

 API calls:      Authorization: Bearer <accessToken>         (token held in JS memory only)
 Media/exports:  /api/media/:id/content?token=<media JWT>    (scoped to one file, read-only)
 Page reload /   POST /api/auth/refresh  (cookie sent automatically, rotated on every use)
 token expiry:
```

| Credential      | Format                                            | Lifetime                      | Stored (client)                    | Stored (server)                                                         |
| --------------- | ------------------------------------------------- | ----------------------------- | ---------------------------------- | ----------------------------------------------------------------------- |
| Password        | —                                                 | —                             | never                              | argon2id PHC string                                                     |
| Access token    | JWT, HS256                                        | 15 min                        | JS memory only                     | not stored; verified, then its `sid` is checked against `auth_sessions` |
| Refresh token   | 256-bit random, base64url                         | 7 days idle, 30 days absolute | httpOnly cookie (`Path=/api/auth`) | SHA-256 hash in `refresh_tokens`                                        |
| Media URL token | JWT, HS256, `aud=verbatim:media`, `mid=<mediaId>` | 6–12 h (time bucket)          | in the URL the API returns         | not stored; `sid` is checked like an access token                       |

## 2. Decisions and why

### JWT access token plus opaque, rotating refresh token

- **Access token (JWT).** Self-contained and short-lived. It is sent as `Authorization: Bearer`,
  so it can't be abused through CSRF: browsers never attach it automatically.
- **Refresh token (opaque, not a JWT).** It has to be revocable and looked up server-side
  anyway. Making it a JWT would only add the risk of trusting its contents. Only its SHA-256
  hash is stored, so a leaked database can't be replayed.
- **Rotation with reuse detection (RFC 9700 §4.14).** Every refresh consumes the presented
  token and issues a new one. If a consumed token is presented again, it was copied, so the
  entire session is revoked: both the thief's copy and the victim's copy stop working.
  - Two tabs refreshing at the same instant is a benign race, not theft. A replay within 10
    seconds returns a retryable `409` instead of revoking the session.
  - The SPA also serialises refreshes across tabs with the Web Locks API.

### Stateless JWTs, but sessions checked on every request

A pure JWT can't be revoked before it expires. Every authenticated request therefore also
checks that the token's session (`sid`) is still active and the user is still enabled. This
is one primary-key lookup. The result:

- sign-out, "sign out other devices", password changes and disabling an account take effect
  **immediately**, not up to 15 minutes later;
- the role is read from the database, never trusted from the token, so promotions and
  demotions also apply immediately.

The trade-off is one indexed query per request. It is negligible next to media work, and it
is what makes session management mean something.

### Where tokens live in the browser

- **Access token: memory only.** It is never written to `localStorage` or `sessionStorage`,
  where any XSS payload could read a long-lived credential.
- **Refresh cookie:** `HttpOnly` (invisible to JavaScript), `SameSite=Strict` (never sent on
  cross-site requests), `Path=/api/auth` (never sent to other endpoints), and `Secure` in
  production.
- **After a reload,** the app calls `/api/auth/refresh` to obtain a new access token, so
  users stay signed in.

### CSRF

- Bearer-authenticated endpoints are not exposed to CSRF.
- The only cookie-authenticated endpoints are `/refresh` and `/logout`. They are protected by
  `SameSite=Strict` **and** an `Origin` allow-list check (`requireTrustedOrigin`).
- CORS does not enable credentials. The SPA is served from the same origin (the Vite proxy in
  development, a reverse proxy in production).

### Media URLs

`<video src>`, `<audio src>` and download links can't send an `Authorization` header.
Instead, the API returns signed URLs:

- **Scope:** one media file (`mid`), read-only routes (`/content` and transcript exports), and
  a separate audience, so a media token is never accepted as an API token, or the reverse.
- **Session binding:** the token carries the session id (`sid`), so signing out kills
  outstanding media URLs too.
- **Stable URLs:** tokens are deterministic within a time bucket. Polling the media endpoint
  therefore doesn't change `<video src>` (which would restart playback), and the browser
  cache keeps working.
- **No leaks into logs:** `?token=` is redacted from request logs, and `Referrer-Policy:
no-referrer` (set by helmet) keeps tokens out of `Referer` headers.

### Passwords

- **Hashing:** argon2id using Node's built-in implementation, with the OWASP-recommended
  minimum parameters (m = 19 MiB, t = 2, p = 1; about 35 ms per hash).
- **Upgradeable parameters:** hashes are stored as PHC strings, so parameters can be raised
  later. Old hashes are re-hashed transparently at the next successful login.
- **Policy (NIST SP 800-63B):**
  - 10–128 characters;
  - known-common passwords are rejected, as are passwords containing the email's local part;
  - no composition rules such as "must contain a symbol";
  - input is Unicode-normalised (NFKC) before hashing.
- **Changing your password** requires the current one and revokes every other session.

### Brute force and account enumeration

| Control                        | Detail                                                                                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Per-account lockout            | 5 failures within 15 minutes locks the email for 15 minutes. Stored in SQL (`login_attempts`), so it survives restarts and is shared across processes. |
| Lockout for unknown emails too | Locking doesn't reveal whether an account exists.                                                                                                      |
| Per-IP rate limits             | Login 10/min, register 5/15 min, refresh 30/min, password change 10/15 min. Responses include `RateLimit-*` and `Retry-After` headers.                 |
| Uniform errors                 | A wrong password and an unknown email return the same `INVALID_CREDENTIALS` message.                                                                   |
| Constant-time verification     | Unknown emails are verified against a dummy argon2 hash, so they take as long as wrong passwords. Hash comparison uses `timingSafeEqual`.              |
| Disabled accounts              | `ACCOUNT_DISABLED` is revealed only after a correct password.                                                                                          |

### Authorization

- **One rule:** media is accessible only to its owner, administrators included
  (`media-access.ts`). Admin powers cover accounts, not content: an admin sees each user's
  file _count_ but never their recordings, transcripts or file names. Jobs and transcripts inherit access from their media file.
- **No existence leaks:** other users' resources return **404**, never 403, so ids can't be
  probed.
- **Enforcement is server-side on every route.** The frontend's route guards are only a
  convenience.
- **Admin-only:** user management, the sign-up toggle, server-side
  import, and dependency details on `/api/health`.
- **Admin safety rails:** admins can't change their own role or status, and the last active
  admin can't be demoted or disabled.
- **Upload order:** uploads are authenticated _before_ multer writes anything to disk.

### First admin and pre-existing data

The first account to register becomes `admin` inside an `IMMEDIATE` transaction, so two
simultaneous sign-ups can't both become admin. That account adopts any media uploaded
before authentication existed. Admins can later close sign-ups; the very first account is
always allowed, so a fresh install can't lock itself out.

## 3. Configuration

| Variable                                              | Default                       | Notes                                                                               |
| ----------------------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------- |
| `JWT_SECRET`                                          | random per process (dev only) | **Required in production**, at least 32 characters. Startup fails if it is missing. |
| `ACCESS_TOKEN_TTL_SECONDS`                            | 900                           |                                                                                     |
| `MEDIA_TOKEN_TTL_SECONDS`                             | 21600                         | Token validity is between 1× and 2× this value.                                     |
| `REFRESH_IDLE_TTL_DAYS` / `REFRESH_ABSOLUTE_TTL_DAYS` | 7 / 30                        |                                                                                     |
| `COOKIE_SECURE`                                       | `true` in production          | Must be true behind HTTPS.                                                          |
| `LOGIN_MAX_FAILURES` / `LOGIN_LOCKOUT_MINUTES`        | 5 / 15                        |                                                                                     |
| `RATE_LIMIT_ENABLED`                                  | true                          |                                                                                     |

## 4. Tests

- `backend/tests/integration/auth.test.ts` (64 tests) attacks the API directly:
  - forged and tampered tokens, `alg: none`, a wrong signing key, expiry;
  - a role claim the database doesn't back up, and audience confusion between token types;
  - refresh rotation, the race window and reuse detection;
  - CSRF origin checks, idle expiry, and instant revocation on logout, device revocation,
    password change and account disabling;
  - lockout (including for unknown emails), rate limiting and uniform errors;
  - cross-user access on every media/job route (404), admin-only routes, media-token
    scoping, and last-admin guards.
- `backend/tests/unit/auth-primitives.test.ts`: argon2id hashing (salting, Unicode
  normalisation, rehash detection), password policy, token audiences, and media-token
  stability.
- `frontend/src/lib/auth/session.test.ts`: bearer attachment, refresh-and-retry, single-flight
  refresh, proactive refresh, and session end on revocation.
- `frontend/src/features/auth/auth.test.tsx`: route guards, open-redirect protection
  (`?next=`), and the sign-in form.

## 5. Not implemented (and what it would take)

| Gap                                 | Approach                                                                                                                                              |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Password reset / email verification | Needs an outbound mail service. Use single-use, hashed, 30-minute tokens; reuse the session revocation built here.                                    |
| MFA (TOTP / WebAuthn)               | Add a second step after the password check, before `startSession`; store an encrypted TOTP secret plus recovery codes.                                |
| SSO (OIDC)                          | An authorization-code + PKCE flow that ends in the same `startSession`, so all session handling is reused.                                            |
| Distributed rate limiting           | The per-IP limiter is in memory. With several API instances, move it to Redis or the gateway (lockouts are already in SQL).                           |
| Key rotation                        | Add a `kid` header and accept the previous key during a rollover window.                                                                              |
| Audit log                           | Auth events are already logged in structured form (sign-in failures, reuse detection, admin actions); ship them to a SIEM or an `audit_events` table. |

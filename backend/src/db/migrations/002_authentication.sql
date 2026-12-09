-- ============================================================================
-- 002 · Authentication & ownership
--
--   users 1 ──< auth_sessions 1 ──< refresh_tokens
--   users 1 ──< media_files                (owner; data is private per user)
--
-- Security notes
--   • Passwords: argon2id PHC strings, never plaintext.
--   • Refresh tokens: only SHA-256 hashes are stored. A leaked DB can't be replayed.
--   • Each refresh rotates the token; presenting an already-rotated token revokes the
--     whole session (refresh-token reuse detection, RFC 9700 §4.14).
-- ============================================================================

CREATE TABLE users (
  id                   TEXT PRIMARY KEY,
  email                TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name                 TEXT NOT NULL,
  password_hash        TEXT NOT NULL,
  role                 TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
  status               TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  password_changed_at  TEXT NOT NULL,
  last_login_at        TEXT,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);

-- ----------------------------------------------------------------------------
-- auth_sessions: one per login (device). Access tokens carry the session id (`sid`)
-- and are rejected as soon as the session is revoked — no waiting for JWT expiry.
-- ----------------------------------------------------------------------------
CREATE TABLE auth_sessions (
  id                   TEXT PRIMARY KEY,
  user_id              TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  user_agent           TEXT,
  ip_address           TEXT,
  created_at           TEXT NOT NULL,
  last_used_at         TEXT NOT NULL,
  idle_expires_at      TEXT NOT NULL,
  absolute_expires_at  TEXT NOT NULL,
  revoked_at           TEXT,
  revoked_reason       TEXT
);

CREATE INDEX idx_auth_sessions_user ON auth_sessions (user_id, revoked_at);

CREATE TABLE refresh_tokens (
  token_hash           TEXT PRIMARY KEY,
  session_id           TEXT NOT NULL REFERENCES auth_sessions (id) ON DELETE CASCADE,
  created_at           TEXT NOT NULL,
  expires_at           TEXT NOT NULL,
  rotated_at           TEXT
);

CREATE INDEX idx_refresh_tokens_session ON refresh_tokens (session_id);

-- ----------------------------------------------------------------------------
-- login_attempts: brute-force lockout keyed by normalised email. Tracked for unknown
-- emails too, so the lockout response doesn't reveal which accounts exist.
-- ----------------------------------------------------------------------------
CREATE TABLE login_attempts (
  identifier           TEXT PRIMARY KEY,
  failures             INTEGER NOT NULL DEFAULT 0,
  first_failed_at      TEXT NOT NULL,
  locked_until         TEXT
);

CREATE TABLE app_settings (
  key                  TEXT PRIMARY KEY,
  value                TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);

INSERT INTO app_settings (key, value, updated_at)
VALUES ('signup_enabled', 'true', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

-- ----------------------------------------------------------------------------
-- Ownership. SQLite can only add a nullable FK column; rows created before this
-- migration (owner NULL) are adopted by the first admin when that account is created.
-- ----------------------------------------------------------------------------
ALTER TABLE media_files ADD COLUMN owner_id TEXT REFERENCES users (id) ON DELETE CASCADE;

CREATE INDEX idx_media_files_owner ON media_files (owner_id, created_at DESC);

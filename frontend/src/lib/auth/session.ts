import { ApiError, type ApiErrorBody } from '@/lib/api/api-error';
import type { AuthPayload } from '@/lib/api/types';

/**
 * Client-side session state.
 *
 *  • The access token lives **only in memory** (never localStorage/sessionStorage), so a
 *    successful XSS can't simply read a long-lived credential out of storage.
 *  • The refresh token is an httpOnly cookie the browser sends to /api/auth only. On page
 *    load, `refreshSession()` exchanges it for a new access token, so a reload doesn't log
 *    the user out.
 *  • Refreshes are single-flight within a tab and serialised across tabs (Web Locks), because
 *    the server rotates the refresh token on every use and treats reuse as theft.
 */

export type SessionEndReason = 'expired' | 'revoked' | 'logout' | 'logout-elsewhere';

interface StoredToken {
  token: string;
  expiresAtMs: number;
}

/** Refresh this long before expiry so in-flight requests don't race the deadline. */
const EXPIRY_SKEW_MS = 30_000;
const LOCK_NAME = 'verbatim-auth-refresh';
const CHANNEL_NAME = 'verbatim-auth';

let current: StoredToken | null = null;
let inflightRefresh: Promise<AuthPayload> | null = null;
const listeners = new Set<(reason: SessionEndReason) => void>();

const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;

// Signing out in one tab signs out every tab.
channel?.addEventListener('message', (event: MessageEvent<{ type: string }>) => {
  if (event.data?.type === 'logout') notifyEnded('logout-elsewhere');
});

export function setSession(payload: AuthPayload): void {
  current = { token: payload.accessToken, expiresAtMs: new Date(payload.expiresAt).getTime() };
}

export function clearSession(): void {
  current = null;
}

export function getAccessToken(): string | null {
  return current?.token ?? null;
}

export function onSessionEnded(listener: (reason: SessionEndReason) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Forget the token and tell the app (AuthProvider) the session is over. */
export function endSession(reason: SessionEndReason): void {
  if (reason === 'logout') channel?.postMessage({ type: 'logout' });
  notifyEnded(reason);
}

function notifyEnded(reason: SessionEndReason): void {
  clearSession();
  listeners.forEach((listener) => listener(reason));
}

/** Exchange the refresh cookie for a fresh access token (and a rotated cookie). */
export function refreshSession(): Promise<AuthPayload> {
  inflightRefresh ??= withCrossTabLock(performRefresh).finally(() => {
    inflightRefresh = null;
  });

  return inflightRefresh;
}

/** A usable access token, refreshing first if it's about to expire. Null when signed out. */
export async function getValidAccessToken(): Promise<string | null> {
  if (!current) return null;

  if (current.expiresAtMs - Date.now() > EXPIRY_SKEW_MS) return current.token;

  try {
    return (await refreshSession()).accessToken;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) endSession('expired');
    return null;
  }
}

async function performRefresh(attempt = 0): Promise<AuthPayload> {
  let response: Response;

  try {
    response = await fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
  } catch {
    throw ApiError.network();
  }

  const body = (await response.json().catch(() => null)) as
    ({ data?: AuthPayload } & ApiErrorBody) | null;

  // 409 = another tab rotated the cookie a moment ago; the jar now holds the new one.
  if (response.status === 409 && attempt === 0) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    return performRefresh(attempt + 1);
  }

  if (!response.ok || !body?.data) throw ApiError.fromBody(response.status, body);

  setSession(body.data);

  return body.data;
}

function withCrossTabLock<T>(work: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;

  return locks ? locks.request(LOCK_NAME, work) : work();
}

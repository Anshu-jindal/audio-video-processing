import { endSession, getValidAccessToken, refreshSession } from '@/lib/auth/session';
import { ApiError, type ApiErrorBody } from './api-error';

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';

interface Envelope<T> {
  data: T;
  meta?: unknown;
}

/**
 * - `refresh` (default): send the access token; on an expired/invalid token, refresh once
 *   and retry; if that fails, end the session.
 * - `attach`: send the token if there is one, never refresh (e.g. logout).
 * - `none`: anonymous (login, register, public config).
 */
export type AuthMode = 'refresh' | 'attach' | 'none';

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  auth?: AuthMode;
}

const REFRESHABLE_CODES = new Set(['TOKEN_EXPIRED', 'INVALID_TOKEN']);

export function buildUrl(path: string, query?: RequestOptions['query']): string {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }

  const search = params.toString();

  return `${API_BASE_URL}${path}${search ? `?${search}` : ''}`;
}

/**
 * Thin fetch wrapper: JSON in/out, bearer authentication with transparent token refresh,
 * unwraps `{ data, meta }` envelopes and converts every failure into an ApiError so UI code
 * handles one error type.
 */
export async function request<T, M = undefined>(
  path: string,
  { body, query, headers, auth = 'refresh', ...init }: RequestOptions = {},
): Promise<{ data: T; meta: M }> {
  const send = async (token: string | null) => {
    try {
      return await fetch(buildUrl(path, query), {
        ...init,
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
          ...(token && { Authorization: `Bearer ${token}` }),
          ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw ApiError.aborted();
      throw ApiError.network();
    }
  };

  let response = await send(auth === 'none' ? null : await getValidAccessToken());

  if (response.status === 401 && auth === 'refresh') {
    response = await retryAfterRefresh(response, send);
  }

  if (response.status === 204) {
    return { data: undefined as T, meta: undefined as M };
  }

  const payload = (await response.json().catch(() => null)) as (Envelope<T> & ApiErrorBody) | null;

  if (!response.ok) {
    throw ApiError.fromBody(response.status, payload);
  }

  return { data: (payload as Envelope<T>).data, meta: (payload as Envelope<T>).meta as M };
}

async function retryAfterRefresh(
  response: Response,
  send: (token: string | null) => Promise<Response>,
): Promise<Response> {
  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as ApiErrorBody | null;
  const code = body?.error?.code ?? '';

  if (!REFRESHABLE_CODES.has(code)) {
    // Revoked session or no credentials at all: refreshing can't help.
    endSession('revoked');
    return response;
  }

  try {
    const { accessToken } = await refreshSession();
    return await send(accessToken);
  } catch {
    endSession('expired');
    return response;
  }
}

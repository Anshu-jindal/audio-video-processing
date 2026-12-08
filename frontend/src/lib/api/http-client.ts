import { ApiError, type ApiErrorBody } from './api-error';

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';

interface Envelope<T> {
  data: T;
  meta?: unknown;
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
}

export function buildUrl(path: string, query?: RequestOptions['query']): string {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }

  const search = params.toString();

  return `${API_BASE_URL}${path}${search ? `?${search}` : ''}`;
}

/**
 * Thin fetch wrapper: JSON in/out, unwraps `{ data, meta }` envelopes and converts every
 * failure into an ApiError so UI code handles one error type.
 */
export async function request<T, M = undefined>(
  path: string,
  { body, query, headers, ...init }: RequestOptions = {},
): Promise<{ data: T; meta: M }> {
  let response: Response;

  try {
    response = await fetch(buildUrl(path, query), {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw ApiError.aborted();
    throw ApiError.network();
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

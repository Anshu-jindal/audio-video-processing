import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { request } from '@/lib/api/http-client';
import type { AuthPayload } from '@/lib/api/types';
import { clearSession, getAccessToken, onSessionEnded, setSession } from './session';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const payload = (token: string, expiresInMs = 15 * 60_000): AuthPayload => ({
  user: {
    id: 'u1',
    email: 'ada@example.com',
    name: 'Ada',
    role: 'user',
    status: 'active',
    lastLoginAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  accessToken: token,
  tokenType: 'Bearer',
  expiresAt: new Date(Date.now() + expiresInMs).toISOString(),
});

const authHeader = (call: unknown[]) =>
  ((call[1] as RequestInit | undefined)?.headers as Record<string, string> | undefined)
    ?.Authorization;

describe('authenticated requests', () => {
  beforeEach(() => {
    clearSession();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('attaches the in-memory access token as a Bearer header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { data: [] }));
    vi.stubGlobal('fetch', fetchMock);
    setSession(payload('token-1'));

    await request('/api/media');

    expect(authHeader(fetchMock.mock.calls[0]!)).toBe('Bearer token-1');
  });

  it('refreshes once and retries when the access token has expired', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/auth/refresh') return json(200, { data: payload('token-2') });

      const auth = (init?.headers as Record<string, string>).Authorization;
      return auth === 'Bearer token-2'
        ? json(200, { data: 'ok' })
        : json(401, { error: { code: 'TOKEN_EXPIRED', message: 'expired' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    setSession(payload('token-1'));

    await expect(request('/api/media')).resolves.toEqual({ data: 'ok', meta: undefined });
    expect(getAccessToken()).toBe('token-2');
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/auth/refresh')).toHaveLength(1);
  });

  it('shares a single refresh between concurrent requests (refresh tokens are single-use)', async () => {
    let refreshes = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/auth/refresh') {
        refreshes += 1;
        await new Promise((resolve) => setTimeout(resolve, 20));
        return json(200, { data: payload('fresh') });
      }

      const auth = (init?.headers as Record<string, string>).Authorization;
      return auth === 'Bearer fresh'
        ? json(200, { data: url })
        : json(401, { error: { code: 'TOKEN_EXPIRED', message: 'expired' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    setSession(payload('stale'));

    await Promise.all([request('/api/a'), request('/api/b'), request('/api/c')]);

    expect(refreshes).toBe(1);
  });

  it('refreshes proactively when the token is about to expire', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url === '/api/auth/refresh'
        ? json(200, { data: payload('renewed') })
        : json(200, { data: 'ok' }),
    );
    vi.stubGlobal('fetch', fetchMock);
    setSession(payload('almost-expired', 5_000));

    await request('/api/media');

    expect(fetchMock.mock.calls[0]![0]).toBe('/api/auth/refresh');
    expect(authHeader(fetchMock.mock.calls[1]!)).toBe('Bearer renewed');
  });

  it('ends the session when the refresh itself is rejected', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/api/auth/refresh'
          ? json(401, { error: { code: 'SESSION_REVOKED', message: 'revoked' } })
          : json(401, { error: { code: 'TOKEN_EXPIRED', message: 'expired' } }),
      ),
    );
    const ended = vi.fn();
    const unsubscribe = onSessionEnded(ended);
    setSession(payload('token-1'));

    await expect(request('/api/media')).rejects.toMatchObject({ status: 401 });

    expect(ended).toHaveBeenCalledWith('expired');
    expect(getAccessToken()).toBeNull();
    unsubscribe();
  });

  it('does not try to refresh a revoked session', async () => {
    const fetchMock = vi.fn(async () =>
      json(401, { error: { code: 'SESSION_REVOKED', message: 'revoked' } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const ended = vi.fn();
    const unsubscribe = onSessionEnded(ended);
    setSession(payload('token-1'));

    await expect(request('/api/media')).rejects.toMatchObject({ code: 'SESSION_REVOKED' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(ended).toHaveBeenCalledWith('revoked');
    unsubscribe();
  });

  it('never attaches a token to anonymous endpoints', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { data: payload('x') }));
    vi.stubGlobal('fetch', fetchMock);
    setSession(payload('secret-token'));

    await request('/api/auth/login', { method: 'POST', body: {}, auth: 'none' });

    expect(authHeader(fetchMock.mock.calls[0]!)).toBeUndefined();
  });
});

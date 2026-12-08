import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from './api-error';
import { buildUrl, request } from './http-client';

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('http client', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('builds URLs and skips empty query values', () => {
    expect(
      buildUrl('/api/media', { page: 2, search: '', pageSize: undefined, transcribe: true }),
    ).toBe('/api/media?page=2&transcribe=true');
  });

  it('unwraps the { data, meta } envelope', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse(200, { data: [1, 2], meta: { total: 2 } })),
    );

    await expect(request('/api/media')).resolves.toEqual({ data: [1, 2], meta: { total: 2 } });
  });

  it('sends JSON bodies with the right headers', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(201, { data: { ok: true } }));
    vi.stubGlobal('fetch', fetchMock);

    await request('/api/media/import', { method: 'POST', body: { path: 'a.mp3' } });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.body).toBe('{"path":"a.mp3"}');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it('converts error envelopes into ApiError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(415, {
          error: { code: 'UNSUPPORTED_FORMAT', message: 'Nope', requestId: 'r1' },
        }),
      ),
    );

    const error = await request('/api/media').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: 'UNSUPPORTED_FORMAT',
      message: 'Nope',
      status: 415,
      requestId: 'r1',
    });
  });

  it('reports network failures distinctly', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    const error = (await request('/api/health').catch((e: unknown) => e)) as ApiError;

    expect(error.isNetworkError).toBe(true);
  });

  it('handles 204 No Content', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));

    await expect(request('/api/media/1', { method: 'DELETE' })).resolves.toEqual({
      data: undefined,
      meta: undefined,
    });
  });
});

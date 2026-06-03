import { describe, expect, it, vi } from 'vitest';

import { ApiError, getCount, getCounts, request, setCount } from './api';

describe('api client', () => {
  it('sends bearer tokens and JSON request bodies', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify({ date: '2026-06-03', count: 7, updated_at: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const response = await setCount('token-123', '2026-06-03', 7);

    expect(response.count).toBe(7);
    expect(fetchMock).toHaveBeenCalledWith('/api/counts/2026-06-03', {
      method: 'PUT',
      headers: expect.any(Headers),
      body: JSON.stringify({ count: 7 }),
    });

    const firstCall = fetchMock.mock.calls.at(0);
    expect(firstCall).toBeDefined();
    const headers = firstCall![1]?.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer token-123');
    expect(headers.get('Content-Type')).toBe('application/json');
  });

  it('omits bearer tokens for public count reads', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/counts?')) {
        return new Response(JSON.stringify({ counts: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ date: '2026-06-03', count: 7, updated_at: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await getCount('2026-06-03');
    await getCounts('2026-06-01', '2026-06-30');

    for (const [, init] of fetchMock.mock.calls) {
      const headers = init?.headers as Headers;
      expect(headers.get('Authorization')).toBeNull();
    }
  });

  it('throws ApiError with server error text', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ error: 'authentication required' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    await expect(getCount('2026-06-03')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      message: 'authentication required',
    });
  });

  it('handles no-content responses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })));

    await expect(request<void>('/api/auth/logout')).resolves.toBeUndefined();
  });

  it('keeps status when error body is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));

    await expect(request('/api/me')).rejects.toBeInstanceOf(ApiError);
  });
});

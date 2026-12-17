import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError, request, unwrap } from './http';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

function stubFetch(...replies: (Response | Error)[]) {
  const fetch = vi.fn(async () => {
    const next = replies.shift();
    if (!next) throw new Error('unexpected call');
    if (next instanceof Error) throw next;
    return next;
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('request', () => {
  it('returns typed data, or the API error without throwing', async () => {
    stubFetch(json(200, { id: 'pay_1' }), json(404, { code: 'NOT_FOUND', message: 'Payment not found' }));
    expect(await request('GET', '/api/x')).toEqual({ ok: true, status: 200, data: { id: 'pay_1' } });
    expect(await request('GET', '/api/y')).toEqual({ ok: false, status: 404, error: { code: 'NOT_FOUND', message: 'Payment not found' } });
  });

  it('retries a GET after a network error or 503, with backoff', async () => {
    const fetch = stubFetch(new TypeError('offline'), json(503, {}), json(200, { ok: 1 }));
    const res = await request('GET', '/api/x');
    expect(res).toMatchObject({ ok: true, data: { ok: 1 } });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('never retries a write: the Idempotency-Key, not the client, makes those safe to repeat', async () => {
    const fetch = stubFetch(json(503, { code: 'UNAVAILABLE', message: 'Try later' }));
    expect(await request('POST', '/api/x', { body: { a: 1 } })).toMatchObject({ ok: false, status: 503 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('gives up after the retries with a network error', async () => {
    stubFetch(new TypeError('offline'), new TypeError('offline'), new TypeError('offline'));
    expect(await request('GET', '/api/x')).toMatchObject({ ok: false, status: 0, error: { code: 'NETWORK' } });
  });

  it('sends JSON, or a Blob as raw bytes with its own type', async () => {
    const fetch = stubFetch(json(200, {}), json(201, {}));
    await request('PUT', '/api/x', { body: { a: 1 } });
    await request('POST', '/api/logo', { body: new Blob(['png'], { type: 'image/png' }) });
    const calls = fetch.mock.calls as unknown as [string, RequestInit][];
    expect(calls[0]![1]).toMatchObject({ body: '{"a":1}', headers: { 'content-type': 'application/json' } });
    expect(calls[1]![1].headers).toEqual({ 'content-type': 'image/png' });
    expect(calls[1]![1].body).toBeInstanceOf(Blob);
  });

  it('times out a hung request', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('timeout', 'TimeoutError'))))),
    );
    expect(await request('GET', '/api/slow', { timeoutMs: 20, retries: 0 })).toMatchObject({ ok: false, error: { code: 'TIMEOUT' } });
  });

  it('unwrap throws an ApiRequestError carrying status and code', () => {
    expect(() => unwrap({ ok: false, status: 403, error: { code: 'FORBIDDEN', message: 'No access' } })).toThrow(ApiRequestError);
    expect(unwrap({ ok: true, status: 200, data: 5 })).toBe(5);
  });
});

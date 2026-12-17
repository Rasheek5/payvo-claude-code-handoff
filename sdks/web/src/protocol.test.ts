import { readFileSync } from 'node:fs';
import {
  CHECKOUT_SDK_QUERY,
  CHECKOUT_SDK_SIGNALS,
  CHECKOUT_SDK_START_PATH,
  CHECKOUT_SESSION_ID_PATTERN,
  checkoutSdkResultPath,
} from '@payvo/schemas';
import { describe, expect, it } from 'vitest';
import { QUERY, SESSION_ID_PATTERN, SIGNALS, START_PATH, checkoutUrl, fetchResult, isSessionId, normalizeCheckoutBase, resultUrl, toResult, type Platform } from './protocol.js';
import { SDK_VERSION } from './version.js';

/** Cases every Payvo SDK runs (sdks/protocol/vectors.json). */
const vectors = JSON.parse(readFileSync(new URL('../../protocol/vectors.json', import.meta.url), 'utf8')) as {
  sessionIds: { valid: string[]; invalid: string[] };
  checkoutBases: { valid: { input: string; normalized: string }[]; invalid: string[] };
  checkoutUrls: { base: string; sessionId: string; platform: Platform; origin?: string; expected: string }[];
  resultUrls: { base: string; sessionId: string; expected: string }[];
  results: { sessionId: string; response: unknown; expected: { status: string; sessionId: string; paymentId?: string; errorCode?: string } }[];
};

describe('protocol vectors', () => {
  it.each(vectors.sessionIds.valid)('accepts session id %j', (id) => expect(isSessionId(id)).toBe(true));
  it.each(vectors.sessionIds.invalid)('refuses session id %j', (id) => expect(isSessionId(id)).toBe(false));
  it.each(vectors.checkoutBases.valid)('accepts checkout base $input', ({ input, normalized }) => expect(normalizeCheckoutBase(input)).toBe(normalized));
  it.each(vectors.checkoutBases.invalid)('refuses checkout base %j', (input) => expect(normalizeCheckoutBase(input)).toBeNull());
  it.each(vectors.checkoutUrls)('builds the $platform checkout URL', (v) => expect(checkoutUrl(v.base, v.sessionId, v.platform, v.origin)).toBe(v.expected));
  it.each(vectors.resultUrls)('builds the result URL', (v) => expect(resultUrl(v.base, v.sessionId)).toBe(v.expected));
  it.each(vectors.results)('maps a $response.status response', ({ sessionId, response, expected }) => {
    const result = toResult(sessionId, response);
    expect(result.status).toBe(expected.status);
    expect(result.sessionId).toBe(expected.sessionId);
    if (expected.paymentId) expect(result).toMatchObject({ paymentId: expected.paymentId });
    if (expected.errorCode) expect(result).toMatchObject({ error: { code: expected.errorCode } });
  });
});

describe('agrees with the server', () => {
  it('uses the same ids, parameters, paths and signals as the hosted checkout', () => {
    expect(SESSION_ID_PATTERN.source).toBe(CHECKOUT_SESSION_ID_PATTERN.source);
    expect(QUERY).toEqual(CHECKOUT_SDK_QUERY);
    expect(START_PATH).toBe(CHECKOUT_SDK_START_PATH);
    expect(SIGNALS).toEqual(CHECKOUT_SDK_SIGNALS);
    expect(new URL(resultUrl('https://pay.payvo.io', 'cs_Q2xU8mZr4vTn6pLk1sYb')).pathname).toBe(checkoutSdkResultPath('cs_Q2xU8mZr4vTn6pLk1sYb'));
  });

  it('reports the version in package.json', () => {
    expect(SDK_VERSION).toBe(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  });
});

describe('fetchResult', () => {
  const id = 'cs_Q2xU8mZr4vTn6pLk1sYb';
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const noSleep = () => Promise.resolve();

  it('reads the outcome without cookies or caching', async () => {
    const calls: [string, RequestInit][] = [];
    const fetch = (async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return json(200, { object: 'checkout_result', sessionId: id, status: 'open', paymentId: null });
    }) as typeof globalThis.fetch;
    expect(await fetchResult('https://pay.payvo.io', id, { fetch })).toEqual({ status: 'canceled', sessionId: id });
    expect(calls[0]![0]).toBe(`https://pay.payvo.io/sdk/v1/sessions/${id}`);
    expect(calls[0]![1]).toMatchObject({ credentials: 'omit', cache: 'no-store' });
  });

  it('retries network errors and 5xx, then gives up with network_error', async () => {
    let n = 0;
    const flaky = (async () => {
      n++;
      if (n === 1) throw new TypeError('offline');
      if (n === 2) return json(503, {});
      return json(200, { object: 'checkout_result', sessionId: id, status: 'completed', paymentId: 'pay_7hR2kW9qLm4xTz8cVb1N' });
    }) as typeof globalThis.fetch;
    expect(await fetchResult('https://pay.payvo.io', id, { fetch: flaky, sleep: noSleep })).toMatchObject({ status: 'completed' });

    n = 0;
    const down = (async () => {
      n++;
      throw new TypeError('offline');
    }) as typeof globalThis.fetch;
    expect(await fetchResult('https://pay.payvo.io', id, { fetch: down, sleep: noSleep })).toMatchObject({ status: 'failed', error: { code: 'network_error' } });
    expect(n).toBe(3);
  });

  it('reports an unknown session without retrying', async () => {
    let n = 0;
    const fetch = (async () => (n++, json(404, { code: 'NOT_FOUND' }))) as typeof globalThis.fetch;
    expect(await fetchResult('https://pay.payvo.io', id, { fetch, sleep: noSleep })).toMatchObject({ status: 'failed', error: { code: 'session_not_found' } });
    expect(n).toBe(1);
  });
});

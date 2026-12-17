import { failed, type CheckoutResult } from './types.js';

/**
 * The checkout SDK protocol, v1 (sdks/PROTOCOL.md). Mirrors packages/schemas/src/checkout-sdk.ts
 * on the server; protocol.test.ts checks both against each other and sdks/protocol/vectors.json.
 */
export const DEFAULT_CHECKOUT_BASE = 'https://pay.payvo.io';
export const SESSION_ID_PATTERN = /^cs_[A-Za-z0-9_-]{20}$/;
export const QUERY = { platform: 'payvo_sdk', origin: 'payvo_origin' } as const;
export const START_PATH = '/sdk/start';
export const MESSAGE_SOURCE = 'payvo-checkout';
export const SIGNALS = ['completed', 'canceled', 'expired'] as const;

export type Platform = 'web' | 'android' | 'ios' | 'react-native' | 'flutter';

/** Plain http only for local development. */
const DEV_HOSTS = new Set(['localhost', '127.0.0.1', '10.0.2.2']);

export const isSessionId = (value: unknown): value is string => typeof value === 'string' && SESSION_ID_PATTERN.test(value);

/** The checkout origin, or null if it isn't one Payvo allows (https, or http on a development host). */
export function normalizeCheckoutBase(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  const secure = url.protocol === 'https:' || (url.protocol === 'http:' && DEV_HOSTS.has(url.hostname));
  const originOnly = url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password;
  // `new URL('https://x?')` drops the empty query; refuse it too, as the input wasn't an origin.
  return secure && originOnly && !/[?#]/.test(input) ? url.origin : null;
}

export function checkoutUrl(base: string, sessionId: string, platform: Platform, origin?: string): string {
  const url = new URL(`/c/${sessionId}`, base);
  url.searchParams.set(QUERY.platform, platform);
  if (origin) url.searchParams.set(QUERY.origin, origin);
  return url.toString();
}

export const resultUrl = (base: string, sessionId: string) => new URL(`/sdk/v1/sessions/${sessionId}`, base).toString();

const isString = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** Payvo's answer as the app's result. Anything unexpected is `failed`, never a guess. */
export function toResult(sessionId: string, body: unknown): CheckoutResult {
  const r = (body ?? {}) as { sessionId?: unknown; status?: unknown; paymentId?: unknown };
  const unexpected = failed(sessionId, 'unexpected_response', 'Payvo returned an unexpected response.');
  if (r.sessionId !== sessionId) return unexpected;
  switch (r.status) {
    case 'completed':
    case 'processing':
      return isString(r.paymentId) ? { status: r.status, sessionId, paymentId: r.paymentId } : unexpected;
    case 'open':
      return { status: 'canceled', sessionId };
    case 'expired':
      return { status: 'expired', sessionId };
    default:
      return unexpected;
  }
}

export interface FetchOptions {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const TIMEOUT_MS = 10_000;
const RETRY_DELAYS_MS = [500, 1000];
const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Reads the outcome from Payvo: 3 tries on network errors and 5xx, 10 s each. */
export async function fetchResult(base: string, sessionId: string, opts: FetchOptions = {}): Promise<CheckoutResult> {
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? defaultSleep;
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await doFetch(resultUrl(base, sessionId), {
        credentials: 'omit',
        cache: 'no-store',
        headers: { accept: 'application/json' },
        signal: controller.signal,
      });
      if (res.status === 404) return failed(sessionId, 'session_not_found', 'This checkout session does not exist.');
      if (res.ok) return toResult(sessionId, await res.json().catch(() => null));
      if (res.status < 500) return failed(sessionId, 'unexpected_response', `Payvo responded ${res.status}.`);
    } catch {
      // Network error or timeout: retried below.
    } finally {
      clearTimeout(timer);
    }
    const delay = RETRY_DELAYS_MS[attempt];
    if (delay === undefined) return failed(sessionId, 'network_error', "Couldn't reach Payvo to confirm the result. Check the payment from your server.");
    await sleep(delay);
  }
}

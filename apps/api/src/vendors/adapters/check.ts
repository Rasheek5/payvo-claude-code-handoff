import type { CredentialCheckResult, VendorCallResult } from './vendor-adapter.js';
import type { VendorHttpResponse } from './vendor-http.js';

const now = () => performance.now();
const MAX_ERROR_LENGTH = 200;

/** Times a vendor call and maps the outcome to a check result without leaking response bodies. */
export async function timedCheck(call: () => Promise<VendorHttpResponse>): Promise<CredentialCheckResult> {
  const r = await timedCall(call);
  if (r.kind === 'network') return { ok: false, httpStatus: null, latencyMs: null, error: r.error };
  const ok = r.res.status >= 200 && r.res.status < 300;
  return { ok, httpStatus: r.res.status, latencyMs: r.latencyMs, error: ok ? null : describeStatus(r.res.status) };
}

type Timed = { kind: 'response'; res: VendorHttpResponse; latencyMs: number } | { kind: 'network'; error: string };

export async function timedCall(call: () => Promise<VendorHttpResponse>): Promise<Timed> {
  const start = now();
  try {
    const res = await call();
    return { kind: 'response', res, latencyMs: Math.round(now() - start) };
  } catch (e) {
    const timeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    return { kind: 'network', error: timeout ? 'Timed out' : 'Could not reach the vendor' };
  }
}

/**
 * Shared create flow (payments, refunds, mandates): call, classify, and let the adapter read a
 * successful body (`onSuccess` throws if the body isn't what it expects). `vendorMessage`
 * extracts the vendor's own error message for 4xx rejections.
 */
export async function createCall<Created extends { kind: 'created' }>(
  call: () => Promise<VendorHttpResponse>,
  onSuccess: (body: unknown) => Created,
  vendorMessage: (body: unknown) => string | undefined,
): Promise<VendorCallResult<Created>> {
  const r = await timedCall(call);
  if (r.kind === 'network') return { kind: 'retryable_error', error: r.error, httpStatus: null, latencyMs: null };
  const { status } = r.res;
  const meta = { httpStatus: status, latencyMs: r.latencyMs };
  const body = parseJson(r.res.body);
  if (status >= 200 && status < 300) {
    try {
      return { ...onSuccess(body), ...meta };
    } catch {
      return { kind: 'retryable_error', error: 'Unexpected response from the vendor', ...meta };
    }
  }
  // Our side (credentials, rate limits) or the vendor's (5xx): another vendor may still succeed.
  if (status === 401 || status === 403 || status === 429 || status >= 500) return { kind: 'retryable_error', error: describeStatus(status), ...meta };
  const message = vendorMessage(body)?.slice(0, MAX_ERROR_LENGTH) ?? describeStatus(status);
  return { kind: 'rejected', error: message, ...meta };
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export function describeStatus(status: number): string {
  if (status === 401 || status === 403) return `Authentication failed (${status})`;
  if (status === 429) return 'Rate limited by the vendor (429)';
  if (status >= 500) return `Vendor error (${status})`;
  return `Unexpected response (${status})`;
}

/** Reads a nested string field without trusting the shape. */
export function str(obj: unknown, ...path: string[]): string | undefined {
  let cur: unknown = obj;
  for (const k of path) {
    if (typeof cur !== 'object' || cur === null) return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return typeof cur === 'string' ? cur : undefined;
}

export type JsonCallResult = { ok: true; json: unknown; httpStatus: number } | { ok: false; error: string; httpStatus: number | null; json: unknown };

/** A vendor call whose JSON body we need. Errors never include response bodies verbatim. */
export async function callJson(call: () => Promise<VendorHttpResponse>): Promise<JsonCallResult> {
  const r = await timedCall(call);
  if (r.kind === 'network') return { ok: false, error: r.error, httpStatus: null, json: undefined };
  const json = parseJson(r.res.body);
  const { status } = r.res;
  if (status >= 200 && status < 300 && json !== undefined) return { ok: true, json, httpStatus: status };
  return { ok: false, error: describeStatus(status), httpStatus: status, json };
}

/** For vendors without a feature: try the next vendor (routing) without calling anyone. */
export const unsupported = (error: string) => ({ kind: 'retryable_error' as const, error, httpStatus: null, latencyMs: null });

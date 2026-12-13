import type { CredentialCheckResult } from './vendor-adapter.js';
import type { VendorHttpResponse } from './vendor-http.js';

/** Times a vendor call and maps the outcome to a check result without leaking response bodies. */
export async function timedCheck(call: () => Promise<VendorHttpResponse>, now: () => number = performance.now.bind(performance)): Promise<CredentialCheckResult> {
  const start = now();
  try {
    const res = await call();
    const latencyMs = Math.round(now() - start);
    if (res.status >= 200 && res.status < 300) return { ok: true, httpStatus: res.status, latencyMs, error: null };
    return { ok: false, httpStatus: res.status, latencyMs, error: describeStatus(res.status) };
  } catch (e) {
    const timeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    return { ok: false, httpStatus: null, latencyMs: null, error: timeout ? 'Timed out' : 'Could not reach the vendor' };
  }
}

function describeStatus(status: number): string {
  if (status === 401 || status === 403) return `Authentication failed (${status})`;
  if (status === 429) return 'Rate limited by the vendor (429)';
  if (status >= 500) return `Vendor error (${status})`;
  return `Unexpected response (${status})`;
}

/**
 * Browser API client. Each app proxies /api/* to the Payvo API (app/api/[...path]/route.ts),
 * so session cookies stay first-party and host-only on admin.payvo.io / merchant.payvo.io.
 */
import { request, type ApiError, type ApiResult, type HttpMethod, type RequestOptions } from '../data/http';
import { confirmStepUp } from './step-up';

export type { ApiError, ApiResult, HttpMethod } from '../data/http';

/**
 * Calls the API from the browser through the app's /api proxy: typed result, timeout, and
 * retries for GETs (see data/http.ts). A Blob body (a picked file) is sent as raw bytes.
 *
 * A sensitive action refused with STEP_UP_REQUIRED asks the user for an emailed code and is sent
 * once more. Safe for writes: the API refused it before doing anything.
 */
export async function api<T>(method: HttpMethod, path: string, body?: unknown, opts: Omit<RequestOptions, 'body'> = {}): Promise<ApiResult<T>> {
  const send = () => request<T>(method, `/api${path}`, { ...opts, body });
  const res = await send();
  if (res.ok || res.error.code !== 'STEP_UP_REQUIRED') return res;
  return (await confirmStepUp()) ? send() : res;
}

/** Map of field path -> first message, from a VALIDATION_FAILED error. */
export function fieldErrors(e: ApiError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of e.issues ?? []) out[i.path] ??= i.message;
  return out;
}

export interface OtpIssued {
  challengeId: string;
  expiresInSeconds: number;
  resendInSeconds: number;
}

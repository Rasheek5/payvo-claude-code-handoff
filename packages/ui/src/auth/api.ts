/**
 * Browser API client. Each app proxies /api/* to the Payvo API (app/api/[...path]/route.ts),
 * so session cookies stay first-party and host-only on admin.payvo.io / merchant.payvo.io.
 */
import { request, type ApiError, type HttpMethod, type RequestOptions } from '../data/http';

export type { ApiError, ApiResult, HttpMethod } from '../data/http';

/**
 * Calls the API from the browser through the app's /api proxy: typed result, timeout, and
 * retries for GETs (see data/http.ts). A Blob body (a picked file) is sent as raw bytes.
 */
export const api = <T>(method: HttpMethod, path: string, body?: unknown, opts: Omit<RequestOptions, 'body'> = {}) =>
  request<T>(method, `/api${path}`, { ...opts, body });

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

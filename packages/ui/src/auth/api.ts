/**
 * Browser API client. Each app proxies /api/* to the Payvo API (app/api/[...path]/route.ts),
 * so session cookies stay first-party and host-only on admin.payvo.io / merchant.payvo.io.
 */
export interface ApiError {
  code: string;
  message: string;
  issues?: { path: string; message: string }[];
  attemptsRemaining?: number;
  retryAfterSeconds?: number;
}

export type ApiResult<T> = { ok: true; status: number; data: T } | { ok: false; status: number; error: ApiError };

const NETWORK_ERROR: ApiError = { code: 'NETWORK', message: 'Could not reach Payvo. Check your connection and try again.' };

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** Calls the API through the app's /api proxy. A Blob body (a picked file) is sent as raw bytes with its own type. */
export async function api<T>(method: HttpMethod, path: string, body?: unknown): Promise<ApiResult<T>> {
  const file = typeof Blob !== 'undefined' && body instanceof Blob;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': file ? body.type || 'application/octet-stream' : 'application/json' },
      body: body === undefined ? undefined : file ? body : JSON.stringify(body),
    });
  } catch {
    return { ok: false, status: 0, error: NETWORK_ERROR };
  }
  const text = await res.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  if (res.ok) return { ok: true, status: res.status, data: json as T };
  const err = json as Partial<ApiError> | undefined;
  return {
    ok: false,
    status: res.status,
    error: err?.code ? (err as ApiError) : { code: 'UNKNOWN', message: 'Something went wrong. Please try again.' },
  };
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

/**
 * The one HTTP client for the Payvo API, used by server components (direct to API_URL with the
 * session cookie) and the browser (through each app's same-origin /api proxy). Plain `fetch`, so
 * Next.js handles it natively; this adds what fetch lacks:
 * - a typed result: `ApiResult<T>`, never a throw for HTTP or network failures;
 * - a timeout (default 15 s), combined with any caller AbortSignal;
 * - retries for safe requests only (GET/HEAD): network errors, 502/503/504 and 429, with backoff
 *   and Retry-After. Writes are never retried here: the API's Idempotency-Key covers those;
 * - JSON bodies, or raw bytes for a Blob (file uploads).
 */

export interface ApiError {
  code: string;
  message: string;
  issues?: { path: string; message: string }[];
  attemptsRemaining?: number;
  retryAfterSeconds?: number;
}

export type ApiResult<T> = { ok: true; status: number; data: T } | { ok: false; status: number; error: ApiError };
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface RequestOptions {
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Default 15 000. */
  timeoutMs?: number;
  /** Extra attempts for GET; default 2. Ignored for writes. */
  retries?: number;
  /** Passed to fetch (server components use 'no-store'). */
  cache?: RequestCache;
}

export const NETWORK_ERROR: ApiError = { code: 'NETWORK', message: 'Could not reach Payvo. Check your connection and try again.' };
const TIMEOUT_ERROR: ApiError = { code: 'TIMEOUT', message: 'Payvo took too long to answer. Please try again.' };
const UNKNOWN_ERROR: ApiError = { code: 'UNKNOWN', message: 'Something went wrong. Please try again.' };

const RETRY_STATUSES = new Set([429, 502, 503, 504]);
const MAX_RETRY_WAIT_MS = 5_000;
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true });
  });

/** 250 ms, 750 ms, … or the server's Retry-After (capped). */
function backoff(attempt: number, res?: Response): number {
  const after = Number(res?.headers.get('retry-after'));
  if (after > 0) return Math.min(after * 1000, MAX_RETRY_WAIT_MS);
  return Math.min(250 * 3 ** attempt, MAX_RETRY_WAIT_MS);
}

function encode(body: unknown): { body?: BodyInit; type?: string } {
  if (body === undefined) return {};
  if (typeof Blob !== 'undefined' && body instanceof Blob) return { body, type: body.type || 'application/octet-stream' };
  return { body: JSON.stringify(body), type: 'application/json' };
}

async function decode<T>(res: Response): Promise<ApiResult<T>> {
  const text = await res.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  if (res.ok) return { ok: true, status: res.status, data: json as T };
  const err = json as Partial<ApiError> | undefined;
  return { ok: false, status: res.status, error: err?.code ? (err as ApiError) : UNKNOWN_ERROR };
}

export async function request<T>(method: HttpMethod, url: string, opts: RequestOptions = {}): Promise<ApiResult<T>> {
  const { body, type } = encode(opts.body);
  const safe = method === 'GET';
  const attempts = 1 + (safe ? (opts.retries ?? 2) : 0);
  for (let attempt = 0; ; attempt++) {
    const timeout = AbortSignal.timeout(opts.timeoutMs ?? 15_000);
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
    let res: Response | undefined;
    try {
      res = await fetch(url, {
        method,
        credentials: 'same-origin',
        headers: { ...(type ? { 'content-type': type } : {}), ...opts.headers },
        body,
        signal,
        ...(opts.cache ? { cache: opts.cache } : {}),
      });
    } catch {
      if (opts.signal?.aborted) return { ok: false, status: 0, error: { code: 'ABORTED', message: 'Request cancelled.' } };
      if (attempt + 1 < attempts) {
        await sleep(backoff(attempt), opts.signal);
        continue;
      }
      return { ok: false, status: 0, error: timeout.aborted ? TIMEOUT_ERROR : NETWORK_ERROR };
    }
    if (RETRY_STATUSES.has(res.status) && attempt + 1 < attempts) {
      await sleep(backoff(attempt, res), opts.signal);
      continue;
    }
    return decode<T>(res);
  }
}

/** For code that wants a throw (TanStack Query functions): carries the API's error and status. */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly error: ApiError,
  ) {
    super(error.message);
    this.name = 'ApiRequestError';
  }
}

export function unwrap<T>(res: ApiResult<T>): T {
  if (!res.ok) throw new ApiRequestError(res.status, res.error);
  return res.data;
}

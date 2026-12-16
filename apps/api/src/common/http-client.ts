export interface HttpRequest {
  method: 'GET' | 'POST' | 'DELETE';
  url: string;
  headers: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface HttpResponse {
  status: number;
  body: string;
}

/** fetch with a timeout and no redirect following (a redirect could leak headers to another host). */
export async function fetchHttp({ method, url, headers, body, timeoutMs = 10_000 }: HttpRequest): Promise<HttpResponse> {
  const res = await fetch(url, { method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
  return { status: res.status, body: await res.text() };
}

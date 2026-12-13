/**
 * Same-origin proxy from an app's /api/* to the Payvo API, resolved at RUNTIME (API_URL),
 * so one build can be deployed against any environment. Keeps session cookies first-party
 * and host-only on each app's domain.
 */
const FORWARD_REQUEST = ['content-type', 'cookie', 'user-agent', 'accept', 'x-forwarded-for', 'idempotency-key'];
const FORWARD_RESPONSE = ['content-type', 'retry-after', 'cache-control', 'content-disposition', 'x-content-type-options', 'x-report-rows', 'x-report-truncated'];

export async function proxyToApi(req: Request, path: string[]): Promise<Response> {
  const base = process.env.API_URL ?? 'http://localhost:4000';
  const url = new URL(req.url);
  const target = `${base.replace(/\/$/, '')}/${path.map(encodeURIComponent).join('/')}${url.search}`;

  const headers = new Headers();
  for (const h of FORWARD_REQUEST) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: req.method,
      headers,
      body: hasBody ? await req.arrayBuffer() : undefined,
      redirect: 'manual',
      cache: 'no-store',
    });
  } catch {
    return Response.json({ code: 'UPSTREAM_UNAVAILABLE', message: 'Payvo is temporarily unavailable. Please try again.' }, { status: 502 });
  }

  const out = new Headers();
  for (const h of FORWARD_RESPONSE) {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  }
  for (const c of upstream.headers.getSetCookie()) out.append('set-cookie', c);
  const body = upstream.status === 204 || upstream.status === 304 ? null : await upstream.arrayBuffer();
  return new Response(body, { status: upstream.status, headers: out });
}

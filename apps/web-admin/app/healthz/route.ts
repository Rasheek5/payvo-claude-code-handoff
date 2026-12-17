/** Liveness for the container and load balancer: the web server is up. Never cached, no data. */
export const dynamic = 'force-dynamic';

export function GET() {
  return new Response('ok', { headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } });
}

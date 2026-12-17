import { buildOpenApi } from '@/lib/openapi';

/** The API description, for SDK generators and tools such as Postman. Public and cacheable. */
export function GET() {
  return Response.json(buildOpenApi(), {
    headers: { 'cache-control': 'public, max-age=300', 'access-control-allow-origin': '*' },
  });
}

import cookie from '@fastify/cookie';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { INestApplicationContext } from '@nestjs/common';
import { ENV, type Env } from './config/env.js';

/** rawBody: vendor webhook signatures are computed over the exact bytes received. */
export const APP_OPTIONS = { rawBody: true } as const;

export function createAdapter(trustProxy: boolean): FastifyAdapter {
  return new FastifyAdapter({ trustProxy, bodyLimit: 1024 * 1024 });
}

/** Shared app setup for main.ts and tests. */
export async function configureApp(app: NestFastifyApplication): Promise<void> {
  await app.register(cookie);
  // JSON-only API: any request body must be application/json. Browsers cannot send that
  // cross-site without a CORS preflight, so form-POST CSRF is blocked (on top of SameSite=Lax).
  app
    .getHttpAdapter()
    .getInstance()
    .addHook('onRequest', async (req, reply) => {
      const hasBody = Number(req.headers['content-length'] ?? 0) > 0 || req.headers['transfer-encoding'] !== undefined;
      const type = (req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
      if (hasBody && type !== 'application/json') {
        await reply.code(415).send({ code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Request body must be application/json' });
      }
    });
  app.enableShutdownHooks();
}

export function envOf(app: INestApplicationContext): Env {
  return app.get<Env>(ENV);
}

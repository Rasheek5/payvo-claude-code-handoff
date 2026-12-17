import cookie from '@fastify/cookie';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { INestApplicationContext } from '@nestjs/common';
import { KYC_CONTENT_TYPES, KYC_MAX_FILE_BYTES } from '@payvo/schemas';
import { ENV, type Env } from './config/env.js';

/** The routes that take raw file bytes (KYC uploads, the business logo). Everything else is JSON only. */
const UPLOAD_ROUTE = /^\/merchant\/(onboarding\/documents\/[a-z_]+\/files|profile\/logo)(\?|$)/;
const UPLOAD_TYPES: readonly string[] = KYC_CONTENT_TYPES;

/** rawBody: vendor webhook signatures are computed over the exact bytes received. */
export const APP_OPTIONS = { rawBody: true } as const;

export function createAdapter(trustProxy: boolean): FastifyAdapter {
  return new FastifyAdapter({ trustProxy, bodyLimit: 1024 * 1024 });
}

/** Shared app setup for main.ts and tests. */
export async function configureApp(app: NestFastifyApplication): Promise<void> {
  await app.register(cookie);
  const fastify = app.getHttpAdapter().getInstance();
  // KYC uploads: raw bytes, up to 10 MB. PDF/JPEG/PNG bodies also need a CORS preflight
  // cross-site, so allowing them on the upload route keeps the CSRF property below.
  fastify.addContentTypeParser(
    [...UPLOAD_TYPES],
    { parseAs: 'buffer', bodyLimit: KYC_MAX_FILE_BYTES },
    (_req, body, done) => done(null, body),
  );
  // JSON-only API: any request body must be application/json. Browsers cannot send that
  // cross-site without a CORS preflight, so form-POST CSRF is blocked (on top of SameSite=Lax).
  fastify.addHook('onRequest', async (req, reply) => {
    const hasBody =
      Number(req.headers['content-length'] ?? 0) > 0 ||
      req.headers['transfer-encoding'] !== undefined;
    const type = (req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
    const upload =
      req.method === 'POST' && UPLOAD_ROUTE.test(req.url) && UPLOAD_TYPES.includes(type);
    if (hasBody && type !== 'application/json' && !upload) {
      await reply
        .code(415)
        .send({ code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Request body must be application/json' });
    }
  });
  app.enableShutdownHooks();
}

export function envOf(app: INestApplicationContext): Env {
  return app.get<Env>(ENV);
}

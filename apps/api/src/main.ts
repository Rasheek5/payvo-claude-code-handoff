import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { APP_OPTIONS, configureApp, createAdapter } from './bootstrap.js';
import { RedactingLogger } from './common/redact.js';
import { loadEnv } from './config/env.js';

async function main() {
  const env = loadEnv();
  // Every log line is scrubbed of PII and secrets (docs/SECURITY.md); logs from startup are held until it's in place.
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, createAdapter(env.TRUST_PROXY), {
    ...APP_OPTIONS,
    bufferLogs: true,
    logger: new RedactingLogger(),
  });
  await configureApp(app);
  await app.listen(env.API_PORT, '0.0.0.0');
}

void main();

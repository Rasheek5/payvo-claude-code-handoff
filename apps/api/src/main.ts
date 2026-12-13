import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { configureApp, createAdapter } from './bootstrap.js';
import { loadEnv } from './config/env.js';

async function main() {
  const env = loadEnv();
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, createAdapter(env.TRUST_PROXY));
  await configureApp(app);
  await app.listen(env.API_PORT, '0.0.0.0');
}

void main();

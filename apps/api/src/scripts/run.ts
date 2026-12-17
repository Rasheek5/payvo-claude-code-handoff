import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplicationContext } from '@nestjs/common';
import { AppModule } from '../app.module.js';
import { RedactingLogger } from '../common/redact.js';

/** Runs an operator task with the API's full wiring (keys via KMS, storage) and no background jobs. */
export async function runTask(task: (app: INestApplicationContext) => Promise<void>): Promise<void> {
  process.env.BACKGROUND_JOBS = 'false';
  const app = await NestFactory.createApplicationContext(AppModule, { logger: new RedactingLogger(), bufferLogs: true });
  try {
    await task(app);
  } finally {
    await app.close();
  }
}

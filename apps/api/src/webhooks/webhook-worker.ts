import { Inject, Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { Poller } from '../common/poller.js';
import { ENV, type Env } from '../config/env.js';
import { DISPATCH_BATCH, WebhookDispatcher } from './webhook-dispatcher.js';

/**
 * In-process outbox poller (owner decision: Postgres outbox now, BullMQ later). Drains full
 * batches back to back, then sleeps. Off with BACKGROUND_JOBS=false (tests call runOnce).
 */
@Injectable()
export class WebhookWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly poller: Poller;

  constructor(
    dispatcher: WebhookDispatcher,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.poller = new Poller(WebhookWorker.name, env.WEBHOOK_POLL_MS, async () => (await dispatcher.runOnce()) === DISPATCH_BATCH);
  }

  onApplicationBootstrap() {
    if (this.env.BACKGROUND_JOBS) this.poller.start();
  }

  onApplicationShutdown() {
    return this.poller.stop();
  }
}

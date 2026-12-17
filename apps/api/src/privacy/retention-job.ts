import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { Poller } from '../common/poller.js';
import { ENV, type Env } from '../config/env.js';
import { PrivacyService } from './privacy.service.js';

/** Retention is in days: checking every few hours is plenty, and each run is idempotent. */
const RETENTION_POLL_MS = 6 * 60 * 60_000;

/** Applies the retention periods (PrivacyService.applyRetention). Off with BACKGROUND_JOBS=false. */
@Injectable()
export class RetentionJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger(RetentionJob.name);
  private readonly poller: Poller;

  constructor(
    privacy: PrivacyService,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.poller = new Poller(RetentionJob.name, RETENTION_POLL_MS, async () => {
      const removed = await privacy.applyRetention();
      if (Object.values(removed).some(Boolean)) this.log.log(`Retention: ${JSON.stringify(removed)}`);
      return false;
    });
  }

  onApplicationBootstrap() {
    if (this.env.BACKGROUND_JOBS) this.poller.start();
  }

  onApplicationShutdown() {
    return this.poller.stop();
  }
}

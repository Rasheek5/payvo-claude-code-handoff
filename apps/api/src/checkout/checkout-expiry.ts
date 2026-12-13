import { Inject, Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { Poller } from '../common/poller.js';
import { ENV, type Env } from '../config/env.js';
import { CheckoutService } from './checkout.service.js';

const EXPIRY_POLL_MS = 60_000;

/**
 * Expires open sessions past their expiry so merchants get checkout.session.expired without
 * anyone opening the page. (Reads expire lazily too.) Off with BACKGROUND_JOBS=false.
 */
@Injectable()
export class CheckoutExpiry implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly poller: Poller;

  constructor(
    checkout: CheckoutService,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.poller = new Poller(CheckoutExpiry.name, EXPIRY_POLL_MS, async () => (await checkout.expireDue()) > 0);
  }

  onApplicationBootstrap() {
    if (this.env.BACKGROUND_JOBS) this.poller.start();
  }

  onApplicationShutdown() {
    return this.poller.stop();
  }
}

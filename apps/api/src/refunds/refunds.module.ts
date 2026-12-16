import { Inject, Injectable, Module, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { Poller } from '../common/poller.js';
import { ENV, type Env } from '../config/env.js';
import { MerchantsModule } from '../merchants/merchants.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { VendorsModule } from '../vendors/vendors.module.js';
import { WebhooksModule } from '../webhooks/webhooks.module.js';
import { AdminRefundsController, MerchantRefundsController, PublicRefundsController } from './refunds.controller.js';
import { RefundsService } from './refunds.service.js';

/** Sends refunds whose first vendor call failed temporarily, and re-checks ones the vendor left pending. */
@Injectable()
export class RefundsWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly poller: Poller;

  constructor(
    refunds: RefundsService,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.poller = new Poller(RefundsWorker.name, env.MONEY_JOBS_POLL_MS, () => refunds.runDue());
  }

  onApplicationBootstrap() {
    if (this.env.BACKGROUND_JOBS) this.poller.start();
  }

  onApplicationShutdown() {
    return this.poller.stop();
  }
}

@Module({
  imports: [MerchantsModule, PaymentsModule, VendorsModule, WebhooksModule],
  controllers: [PublicRefundsController, AdminRefundsController, MerchantRefundsController],
  providers: [RefundsService, RefundsWorker],
  exports: [RefundsService],
})
export class RefundsModule {}

import { Inject, Injectable, Module, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { Poller } from '../common/poller.js';
import { ENV, type Env } from '../config/env.js';
import { MerchantsModule } from '../merchants/merchants.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { RoutingModule } from '../routing/routing.module.js';
import { VendorsModule } from '../vendors/vendors.module.js';
import { WebhooksModule } from '../webhooks/webhooks.module.js';
import { AdminMandatesController, HostedMandatesController, PublicMandatesController } from './mandates.controller.js';
import { MandatesService } from './mandates.service.js';

/** Fails mandates nobody authorised in time and expires ones past their end date. */
@Injectable()
export class MandatesWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly poller: Poller;

  constructor(
    mandates: MandatesService,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.poller = new Poller(MandatesWorker.name, env.MONEY_JOBS_POLL_MS, () => mandates.expireDue());
  }

  onApplicationBootstrap() {
    if (this.env.BACKGROUND_JOBS) this.poller.start();
  }

  onApplicationShutdown() {
    return this.poller.stop();
  }
}

@Module({
  imports: [MerchantsModule, PaymentsModule, RoutingModule, VendorsModule, WebhooksModule],
  controllers: [PublicMandatesController, AdminMandatesController, HostedMandatesController],
  providers: [MandatesService, MandatesWorker],
  exports: [MandatesService],
})
export class MandatesModule {}

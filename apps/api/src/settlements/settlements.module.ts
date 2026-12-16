import { Module } from '@nestjs/common';
import { OnboardingDataModule } from '../onboarding/onboarding-data.module.js';
import { PayoutsModule } from '../payouts/payouts.module.js';
import { WebhooksModule } from '../webhooks/webhooks.module.js';
import { SettlementJobs, SettlementWorker } from './settlement-jobs.js';
import { SettlementPayouts } from './settlement-payouts.js';
import { SettlementTransitions } from './settlement-transitions.js';
import { PayoutWebhooksController, MerchantSettlementsController, SettlementsController } from './settlements.controller.js';
import { SettlementsService } from './settlements.service.js';

/** Payouts to merchants (Phase 8). OnboardingData gives the bank account to pay; PayoutsModule the providers that send it. */
@Module({
  imports: [OnboardingDataModule, WebhooksModule, PayoutsModule],
  controllers: [SettlementsController, MerchantSettlementsController, PayoutWebhooksController],
  providers: [SettlementsService, SettlementJobs, SettlementTransitions, SettlementPayouts, SettlementWorker],
  exports: [SettlementJobs, SettlementPayouts],
})
export class SettlementsModule {}

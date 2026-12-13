import { Module } from '@nestjs/common';
import { OnboardingDataModule } from '../onboarding/onboarding-data.module.js';
import { WebhooksModule } from '../webhooks/webhooks.module.js';
import { SettlementJobs, SettlementWorker } from './settlement-jobs.js';
import { SettlementsController } from './settlements.controller.js';
import { SettlementsService } from './settlements.service.js';

/** Payouts to merchants (Phase 8). OnboardingData gives the bank account to pay. */
@Module({
  imports: [OnboardingDataModule, WebhooksModule],
  controllers: [SettlementsController],
  providers: [SettlementsService, SettlementJobs, SettlementWorker],
  exports: [SettlementJobs],
})
export class SettlementsModule {}

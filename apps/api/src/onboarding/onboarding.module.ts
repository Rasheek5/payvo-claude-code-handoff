import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module.js';
import { ApplicationsService } from './applications.service.js';
import { KycFilesService } from './kyc-files.service.js';
import { OnboardingDataModule } from './onboarding-data.module.js';
import { ApplicationsController, MerchantOnboardingController } from './onboarding.controller.js';
import { OnboardingService } from './onboarding.service.js';
import { WebsiteChecker } from './website-checker.js';
import { HttpWebsiteFetcher, WebsiteFetcher } from './website-fetcher.js';

@Module({
  imports: [BillingModule, OnboardingDataModule],
  controllers: [MerchantOnboardingController, ApplicationsController],
  providers: [OnboardingService, ApplicationsService, KycFilesService, WebsiteChecker, { provide: WebsiteFetcher, useClass: HttpWebsiteFetcher }],
})
export class OnboardingModule {}

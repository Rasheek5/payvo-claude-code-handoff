import { Module } from '@nestjs/common';
import { ApplicationsService } from './applications.service.js';
import { KycFilesService } from './kyc-files.service.js';
import { OnboardingData } from './onboarding-data.js';
import { ApplicationsController, MerchantOnboardingController } from './onboarding.controller.js';
import { OnboardingService } from './onboarding.service.js';
import { WebsiteChecker } from './website-checker.js';
import { HttpWebsiteFetcher, WebsiteFetcher } from './website-fetcher.js';

@Module({
  controllers: [MerchantOnboardingController, ApplicationsController],
  providers: [OnboardingService, ApplicationsService, KycFilesService, OnboardingData, WebsiteChecker, { provide: WebsiteFetcher, useClass: HttpWebsiteFetcher }],
})
export class OnboardingModule {}

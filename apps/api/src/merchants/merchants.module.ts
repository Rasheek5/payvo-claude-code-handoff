import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { OnboardingDataModule } from '../onboarding/onboarding-data.module.js';
import { MerchantAccountsService } from './merchant-accounts.service.js';
import { MerchantApiKeysService } from './merchant-api-keys.service.js';
import { MerchantInvitesService } from './merchant-invites.service.js';
import { MerchantApiKeysController, MerchantsController } from './merchants.controller.js';
import { MerchantsService } from './merchants.service.js';

@Module({
  imports: [AuthModule, OnboardingDataModule],
  controllers: [MerchantsController, MerchantApiKeysController],
  providers: [MerchantInvitesService, MerchantsService, MerchantApiKeysService, MerchantAccountsService],
  exports: [MerchantApiKeysService],
})
export class MerchantsModule {}

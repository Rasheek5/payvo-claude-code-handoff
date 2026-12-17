import { Module } from '@nestjs/common';
import { OnboardingDataModule } from '../onboarding/onboarding-data.module.js';
import { AdminProfileChangesController, MerchantLogoController, MerchantProfileController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';

/** Merchant Business Profile and its change requests. */
@Module({ imports: [OnboardingDataModule], controllers: [MerchantProfileController, MerchantLogoController, AdminProfileChangesController], providers: [ProfileService] })
export class ProfileModule {}

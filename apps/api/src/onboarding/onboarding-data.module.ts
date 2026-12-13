import { Module } from '@nestjs/common';
import { OnboardingData } from './onboarding-data.js';

/**
 * Reads onboarding answers (bank accounts, directors). Its own module so merchant accounts and
 * settlements can use it without importing OnboardingModule and its billing dependencies.
 */
@Module({ providers: [OnboardingData], exports: [OnboardingData] })
export class OnboardingDataModule {}

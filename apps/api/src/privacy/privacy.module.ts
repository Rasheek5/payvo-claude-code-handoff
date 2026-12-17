import { Module } from '@nestjs/common';
import { AdminPrivacyController, MerchantPrivacyController } from './privacy.controller.js';
import { PrivacyService } from './privacy.service.js';
import { RetentionJob } from './retention-job.js';

@Module({
  controllers: [AdminPrivacyController, MerchantPrivacyController],
  providers: [PrivacyService, RetentionJob],
  exports: [PrivacyService],
})
export class PrivacyModule {}

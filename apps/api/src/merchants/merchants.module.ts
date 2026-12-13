import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MerchantApiKeysService } from './merchant-api-keys.service.js';
import { MerchantInvitesService } from './merchant-invites.service.js';
import { MerchantsController } from './merchants.controller.js';
import { MerchantsService } from './merchants.service.js';

@Module({
  imports: [AuthModule],
  controllers: [MerchantsController],
  providers: [MerchantInvitesService, MerchantsService, MerchantApiKeysService],
  exports: [MerchantApiKeysService],
})
export class MerchantsModule {}

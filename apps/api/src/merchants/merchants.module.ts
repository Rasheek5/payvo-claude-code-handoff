import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MerchantInvitesService } from './merchant-invites.service.js';
import { MerchantsController } from './merchants.controller.js';

@Module({ imports: [AuthModule], controllers: [MerchantsController], providers: [MerchantInvitesService] })
export class MerchantsModule {}

import { Module } from '@nestjs/common';
import { MerchantsModule } from '../merchants/merchants.module.js';
import { RoutingModule } from '../routing/routing.module.js';
import { VendorsModule } from '../vendors/vendors.module.js';
import { WebhooksModule } from '../webhooks/webhooks.module.js';
import { MerchantKeyGuard } from './merchant-key.guard.js';
import { PaymentProcessor } from './payment-processor.js';
import { PaymentTransitions } from './payment-transitions.js';
import { AdminPaymentsController, PublicPaymentsController, VendorWebhooksController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { VendorWebhooksService } from './vendor-webhooks.service.js';

@Module({
  imports: [MerchantsModule, RoutingModule, VendorsModule, WebhooksModule],
  controllers: [PublicPaymentsController, AdminPaymentsController, VendorWebhooksController],
  providers: [PaymentsService, PaymentProcessor, PaymentTransitions, VendorWebhooksService, MerchantKeyGuard],
  exports: [PaymentsService, PaymentTransitions, MerchantKeyGuard],
})
export class PaymentsModule {}

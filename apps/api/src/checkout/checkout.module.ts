import { Module } from '@nestjs/common';
import { MerchantsModule } from '../merchants/merchants.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { RoutingModule } from '../routing/routing.module.js';
import { VendorsModule } from '../vendors/vendors.module.js';
import { WebhooksModule } from '../webhooks/webhooks.module.js';
import { CheckoutExpiry } from './checkout-expiry.js';
import { HostedCheckoutController, MerchantCheckoutController } from './checkout.controller.js';
import { CheckoutService } from './checkout.service.js';

@Module({
  imports: [MerchantsModule, PaymentsModule, RoutingModule, VendorsModule, WebhooksModule],
  controllers: [MerchantCheckoutController, HostedCheckoutController],
  providers: [CheckoutService, CheckoutExpiry],
  exports: [CheckoutService],
})
export class CheckoutModule {}

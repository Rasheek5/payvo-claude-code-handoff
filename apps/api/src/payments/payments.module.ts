import { Module } from '@nestjs/common';
import { InvoiceSettlement } from '../billing/invoice-settlement.js';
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
  // InvoiceSettlement lives here because payment transitions settle invoices (see billing/).
  providers: [PaymentsService, PaymentProcessor, PaymentTransitions, VendorWebhooksService, MerchantKeyGuard, InvoiceSettlement],
  exports: [PaymentsService, PaymentTransitions, MerchantKeyGuard, InvoiceSettlement],
})
export class PaymentsModule {}

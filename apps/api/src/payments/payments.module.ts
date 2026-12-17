import { Module } from '@nestjs/common';
import { InvoiceSettlement } from '../billing/invoice-settlement.js';
import { RefundTransitions } from '../refunds/refund-transitions.js';
import { RiskEngine } from '../risk/risk-engine.js';
import { MerchantsModule } from '../merchants/merchants.module.js';
import { RoutingModule } from '../routing/routing.module.js';
import { VendorsModule } from '../vendors/vendors.module.js';
import { WebhooksModule } from '../webhooks/webhooks.module.js';
import { MerchantKeyGuard } from './merchant-key.guard.js';
import { PaymentActions } from './payment-actions.js';
import { PaymentProcessor } from './payment-processor.js';
import { PaymentTransitions } from './payment-transitions.js';
import { AdminPaymentsController, PublicPaymentsController, VendorWebhooksController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { VendorWebhooksService } from './vendor-webhooks.service.js';

@Module({
  imports: [MerchantsModule, RoutingModule, VendorsModule, WebhooksModule],
  controllers: [PublicPaymentsController, AdminPaymentsController, VendorWebhooksController],
  // Provided here because payments need them and their own modules need payments: payment
  // transitions settle invoices, vendor webhooks finish refunds, new payments meet risk rules.
  providers: [PaymentsService, PaymentActions, PaymentProcessor, PaymentTransitions, VendorWebhooksService, MerchantKeyGuard, InvoiceSettlement, RefundTransitions, RiskEngine],
  exports: [PaymentsService, PaymentActions, PaymentTransitions, MerchantKeyGuard, InvoiceSettlement, RefundTransitions],
})
export class PaymentsModule {}

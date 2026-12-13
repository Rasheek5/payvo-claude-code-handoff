import { Module } from '@nestjs/common';
import { CheckoutModule } from '../checkout/checkout.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { BillingJobs, BillingWorker } from './billing-jobs.js';
import { InvoicesController, MerchantBillingController, PlansController, PublicInvoicesController, SubscriptionsController } from './billing.controller.js';
import { InvoicesService } from './invoices.service.js';
import { PlansService } from './plans.service.js';
import { SubscriptionsService } from './subscriptions.service.js';

/** Plans, subscriptions and invoices (Phase 7). InvoiceSettlement comes from PaymentsModule. */
@Module({
  imports: [CheckoutModule, PaymentsModule],
  controllers: [PlansController, SubscriptionsController, InvoicesController, PublicInvoicesController, MerchantBillingController],
  providers: [PlansService, SubscriptionsService, InvoicesService, BillingJobs, BillingWorker],
  exports: [PlansService, SubscriptionsService, BillingJobs],
})
export class BillingModule {}

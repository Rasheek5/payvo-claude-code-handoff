import { Body, Controller, Get, HttpCode, Param, Post, Put, Patch, Query } from '@nestjs/common';
import {
  createSubscriptionSchema,
  invoiceListQuerySchema,
  markInvoicePaidSchema,
  planInputSchema,
  subscriptionListQuerySchema,
  updateSubscriptionSchema,
  voidInvoiceSchema,
  type CreateSubscription,
  type InvoiceListQuery,
  type MarkInvoicePaid,
  type SubscriptionListQuery,
  type UpdateSubscription,
  type VoidInvoice,
} from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor, merchantOf } from '../auth/auth.service.js';
import { CurrentAuth, Public, RequirePermission, RequireSession, type AuthContext } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { InvoicesService } from './invoices.service.js';
import { PlansService } from './plans.service.js';
import { SubscriptionsService } from './subscriptions.service.js';
import { LIMITS, RateLimit } from '../rate-limit/rate-limit.js';

type PlanBody = z.output<typeof planInputSchema>;

/** Admin → Subscriptions: plan cards, "Edit Plan", "+ Add Custom Plan". */
@Controller('admin/plans')
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  @RequirePermission('subscriptions', 'view')
  @Get()
  list() {
    return this.plans.list();
  }

  @RequirePermission('subscriptions', 'edit')
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(planInputSchema)) body: PlanBody, @Meta() meta: RequestMeta) {
    return this.plans.create(body, actorFor(auth.user), meta);
  }

  @RequirePermission('subscriptions', 'edit')
  @Put(':id')
  update(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body(new ZodPipe(planInputSchema)) body: PlanBody, @Meta() meta: RequestMeta) {
    return this.plans.update(id, body, actorFor(auth.user), meta);
  }
}

/** Admin → Subscriptions: table, "Add Subscription", "Edit Subscription". */
@Controller('admin/subscriptions')
export class SubscriptionsController {
  constructor(private readonly subscriptions: SubscriptionsService) {}

  @RequirePermission('subscriptions', 'view')
  @Get()
  list(@Query(new ZodPipe(subscriptionListQuerySchema)) q: SubscriptionListQuery) {
    return this.subscriptions.list(q);
  }

  @RequirePermission('subscriptions', 'edit')
  @Get('billable-merchants')
  billableMerchants() {
    return this.subscriptions.billableMerchants();
  }

  @RequirePermission('subscriptions', 'edit')
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(createSubscriptionSchema)) body: CreateSubscription, @Meta() meta: RequestMeta) {
    return this.subscriptions.create(body, actorFor(auth.user), meta);
  }

  @RequirePermission('subscriptions', 'edit')
  @Patch(':id')
  update(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body(new ZodPipe(updateSubscriptionSchema)) body: UpdateSubscription, @Meta() meta: RequestMeta) {
    return this.subscriptions.update(id, body, actorFor(auth.user), meta);
  }
}

/** Admin → Subscriptions → Invoices. */
@Controller('admin/invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @RequirePermission('subscriptions', 'view')
  @Get()
  list(@Query(new ZodPipe(invoiceListQuerySchema)) q: InvoiceListQuery) {
    return this.invoices.list(q);
  }

  @RequirePermission('subscriptions', 'edit')
  @Post(':id/mark-paid')
  @HttpCode(200)
  markPaid(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body(new ZodPipe(markInvoicePaidSchema)) body: MarkInvoicePaid, @Meta() meta: RequestMeta) {
    return this.invoices.markPaid(id, body, actorFor(auth.user), meta);
  }

  @RequirePermission('subscriptions', 'edit')
  @Post(':id/void')
  @HttpCode(200)
  void(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body(new ZodPipe(voidInvoiceSchema)) body: VoidInvoice, @Meta() meta: RequestMeta) {
    return this.invoices.void(id, body.reason, actorFor(auth.user), meta);
  }
}

/** Hosted invoice page (pay.payvo.io/i/:id). No login: the unguessable invoice id is the credential. */
@Controller('billing/invoices')
@Public()
@RateLimit(...LIMITS.publicPage)
export class PublicInvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Get(':id')
  view(@Param('id') id: string) {
    return this.invoices.publicView(id);
  }

  @Post(':id/pay')
  @HttpCode(200)
  pay(@Param('id') id: string) {
    return this.invoices.payUrl(id);
  }
}

/** The signed-in merchant's plan and invoices (merchant.payvo.io). */
@Controller('merchant/billing')
@RequireSession('merchant')
export class MerchantBillingController {
  constructor(private readonly invoices: InvoicesService) {}

  @Get()
  view(@CurrentAuth() auth: AuthContext) {
    return this.invoices.forMerchant(merchantOf(auth.user));
  }
}

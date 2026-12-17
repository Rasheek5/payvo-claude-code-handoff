import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, type RawBodyRequest } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import {
  markSettlementFailedSchema,
  markSettlementPaidSchema,
  sendSettlementSchema,
  settlementListQuerySchema,
  type MarkSettlementPaid,
  type SettlementListQuery,
} from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, PanelMerchant, Public, RequireMerchantPermission, RequirePermission, type AuthContext, RequireStepUp } from '../auth/guards.js';
import { apiError } from '../common/errors.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { SettlementPayouts } from './settlement-payouts.js';
import { withoutProvider } from './settlement-views.js';
import { SettlementsService } from './settlements.service.js';
import { SkipRateLimit } from '../rate-limit/rate-limit.js';

@Controller('admin/settlements')
export class SettlementsController {
  constructor(
    private readonly settlements: SettlementsService,
    private readonly payouts: SettlementPayouts,
  ) {}

  @RequirePermission('settlements', 'view')
  @Get()
  list(@Query(new ZodPipe(settlementListQuerySchema)) q: SettlementListQuery) {
    return this.settlements.list(q);
  }

  @RequirePermission('settlements', 'view')
  @Get(':id')
  get(@Param('id') id: string) {
    return this.settlements.get(id);
  }

  /** Full account number for the transfer: edit access only, audited. */
  @RequirePermission('settlements', 'edit')
  @RequireStepUp()
  @Get(':id/bank-details')
  bankDetails(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Meta() meta: RequestMeta) {
    return this.settlements.bankDetails(id, actorFor(auth.user), meta);
  }

  /** Sends the payout through a payout provider (Finance's choice; the currency default is only preselected). */
  @RequirePermission('settlements', 'edit')
  @RequireStepUp()
  @Post(':id/send')
  @HttpCode(200)
  send(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body(new ZodPipe(sendSettlementSchema)) body: { providerId: string }, @Meta() meta: RequestMeta) {
    return this.payouts.send(id, body.providerId, actorFor(auth.user), meta);
  }

  @RequirePermission('settlements', 'edit')
  @RequireStepUp()
  @Post(':id/mark-paid')
  @HttpCode(200)
  markPaid(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body(new ZodPipe(markSettlementPaidSchema)) body: MarkSettlementPaid, @Meta() meta: RequestMeta) {
    return this.settlements.markPaid(id, body, actorFor(auth.user), meta);
  }

  @RequirePermission('settlements', 'edit')
  @Post(':id/mark-failed')
  @HttpCode(200)
  markFailed(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(markSettlementFailedSchema)) body: z.output<typeof markSettlementFailedSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.settlements.markFailed(id, body.reason, actorFor(auth.user), meta);
  }
}

/** Inbound payout provider events. Authenticated by the provider's signature over the raw body. */
/** Merchant panel → Settlements: the signed-in merchant's payouts (read only). */
@Controller('merchant/settlements')
export class MerchantSettlementsController {
  constructor(private readonly settlements: SettlementsService) {}

  @RequireMerchantPermission('settlements', 'view')
  @Get()
  async list(@PanelMerchant() merchantId: string, @Query(new ZodPipe(settlementListQuerySchema)) q: SettlementListQuery) {
    const list = await this.settlements.list({ ...q, merchantId });
    return { ...list, data: list.data.map(withoutProvider) };
  }

  @RequireMerchantPermission('settlements', 'view')
  @Get(':id')
  async get(@PanelMerchant() merchantId: string, @Param('id') id: string) {
    return withoutProvider(await this.settlements.get(id, merchantId));
  }
}

@Controller('webhooks/payouts')
@SkipRateLimit()
export class PayoutWebhooksController {
  constructor(private readonly payouts: SettlementPayouts) {}

  @Public()
  @Post(':providerId')
  @HttpCode(200)
  async receive(@Param('providerId') providerId: string, @Req() req: RawBodyRequest<FastifyRequest>) {
    if (!req.rawBody) throw apiError(400, 'VALIDATION_FAILED', 'Empty body');
    const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
    return { received: true, result: await this.payouts.webhook(providerId, req.rawBody.toString('utf8'), headers) };
  }
}

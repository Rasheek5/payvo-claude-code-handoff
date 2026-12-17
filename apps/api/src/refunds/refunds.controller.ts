import { Body, Controller, Get, Headers, Param, Post, Query, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  adminRefundQuerySchema,
  adminRefundSchema,
  createRefundSchema,
  idempotencyKeySchema,
  refundListQuerySchema,
  type AdminRefundQuery,
  type RefundListQuery,
} from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, PanelMerchant, RequireMerchantPermission, RequirePermission, type AuthContext, RequireStepUp } from '../auth/guards.js';
import { apiError } from '../common/errors.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import type { MerchantCaller } from '../merchants/merchant-api-keys.service.js';
import { Caller, MerchantApi } from '../payments/merchant-key.guard.js';
import { RefundsService } from './refunds.service.js';

/** Public merchant API: POST /v1/refunds (no approval step; owner decision 2026-12-13). */
@Controller('v1/refunds')
@MerchantApi('refunds')
export class PublicRefundsController {
  constructor(private readonly refunds: RefundsService) {}

  @Post()
  async create(
    @Caller() caller: MerchantCaller,
    @Headers('idempotency-key') rawKey: string | undefined,
    @Body(new ZodPipe(createRefundSchema)) body: z.output<typeof createRefundSchema>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const key = idempotencyKeySchema.safeParse(rawKey);
    if (!key.success) throw apiError(400, 'VALIDATION_FAILED', 'Send an Idempotency-Key header (1–255 characters), unique per refund');
    const { refund, replayed } = await this.refunds.create(caller, body, key.data);
    void reply.status(replayed ? 200 : 201).header('idempotent-replayed', String(replayed));
    return refund;
  }

  @Get()
  list(@Caller() caller: MerchantCaller, @Query(new ZodPipe(refundListQuerySchema)) q: RefundListQuery) {
    return this.refunds.list(caller, q);
  }

  @Get(':id')
  get(@Caller() caller: MerchantCaller, @Param('id') id: string) {
    return this.refunds.get(caller, id);
  }
}

@Controller('admin')
export class AdminRefundsController {
  constructor(private readonly refunds: RefundsService) {}

  @RequirePermission('refunds', 'view')
  @Get('refunds')
  list(@Query(new ZodPipe(adminRefundQuerySchema)) q: AdminRefundQuery) {
    return this.refunds.adminList(q);
  }

  @RequirePermission('refunds', 'edit')
  @RequireStepUp()
  @Post('payments/:id/refunds')
  create(
    @CurrentAuth() auth: AuthContext,
    @Param('id') paymentId: string,
    @Body(new ZodPipe(adminRefundSchema)) body: z.output<typeof adminRefundSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.refunds.createForAdmin(paymentId, body, actorFor(auth.user), meta);
  }
}

/** Merchant panel → Refunds: the signed-in merchant's refunds. */
@Controller('merchant/refunds')
export class MerchantRefundsController {
  constructor(private readonly refunds: RefundsService) {}

  @RequireMerchantPermission('refunds', 'view')
  @Get()
  list(@PanelMerchant() merchantId: string, @Query(new ZodPipe(adminRefundQuerySchema)) q: AdminRefundQuery) {
    return this.refunds.adminList({ ...q, merchantId }, { staffNames: false });
  }
}

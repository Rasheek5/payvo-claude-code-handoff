import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  adminPaymentQuerySchema,
  createPaymentSchema,
  idempotencyKeySchema,
  paymentListQuerySchema,
  simulateOutcomeSchema,
  type AdminPaymentQuery,
  type SimulateOutcome,
  type PaymentListQuery,
} from '@payvo/schemas';
import type { z } from 'zod';
import { Public, RequirePermission } from '../auth/guards.js';
import { apiError } from '../common/errors.js';
import { ZodPipe } from '../common/zod.pipe.js';
import type { MerchantCaller } from '../merchants/merchant-api-keys.service.js';
import { Caller, MerchantApi } from './merchant-key.guard.js';
import { PaymentsService } from './payments.service.js';
import { VendorWebhooksService } from './vendor-webhooks.service.js';
import { SkipRateLimit } from '../rate-limit/rate-limit.js';

/** Public merchant API (docs/04). Authenticated with `Authorization: Bearer pvsk_…`. */
@Controller('v1/payments')
@MerchantApi('payments')
export class PublicPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post()
  async create(
    @Caller() caller: MerchantCaller,
    @Headers('idempotency-key') rawKey: string | undefined,
    @Body(new ZodPipe(createPaymentSchema)) body: z.output<typeof createPaymentSchema>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const key = idempotencyKeySchema.safeParse(rawKey);
    if (!key.success) throw apiError(400, 'VALIDATION_FAILED', 'Send an Idempotency-Key header (1–255 characters), unique per payment');
    const { payment, replayed } = await this.payments.create(caller, body, key.data);
    void reply.status(replayed ? 200 : 201).header('idempotent-replayed', String(replayed));
    return payment;
  }

  @Get()
  list(@Caller() caller: MerchantCaller, @Query(new ZodPipe(paymentListQuerySchema)) q: PaymentListQuery) {
    return this.payments.list(caller, q);
  }

  @Get(':id')
  get(@Caller() caller: MerchantCaller, @Param('id') id: string) {
    return this.payments.retrieve(caller, id);
  }

  /** Test mode: the customer's outcome at Payvo's test processor (nextAction `simulator`). */
  @Post(':id/simulate')
  @HttpCode(200)
  simulate(@Caller() caller: MerchantCaller, @Param('id') id: string, @Body(new ZodPipe(simulateOutcomeSchema)) body: SimulateOutcome) {
    return this.payments.simulate(caller, id, body);
  }
}

@Controller('admin/payments')
export class AdminPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @RequirePermission('merchants', 'view')
  @Get()
  list(@Query(new ZodPipe(adminPaymentQuerySchema)) q: AdminPaymentQuery) {
    return this.payments.adminList(q);
  }

  @RequirePermission('merchants', 'view')
  @Get(':id')
  get(@Param('id') id: string) {
    return this.payments.adminGet(id);
  }
}

/** Inbound vendor events. Authenticated by the vendor's signature over the raw body. */
@Controller('webhooks/vendors')
/** Vendor servers send bursts; the signature over the raw body is the check. */
@SkipRateLimit()
export class VendorWebhooksController {
  constructor(private readonly webhooks: VendorWebhooksService) {}

  @Public()
  @Post(':slug')
  @HttpCode(200)
  async receive(@Param('slug') slug: string, @Req() req: RawBodyRequest<FastifyRequest>) {
    if (!req.rawBody) throw apiError(400, 'VALIDATION_FAILED', 'Empty body');
    const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
    const result = await this.webhooks.handle(slug, req.rawBody.toString('utf8'), headers);
    return { received: true, result };
  }
}

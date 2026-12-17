import { Body, Controller, Get, Headers, HttpCode, Param, Post, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { createCheckoutSessionSchema, idempotencyKeySchema, simulateOutcomeSchema, startCheckoutPaymentSchema, type SimulateOutcome, type StartCheckoutPayment } from '@payvo/schemas';
import type { z } from 'zod';
import { Public } from '../auth/guards.js';
import { apiError } from '../common/errors.js';
import { ZodPipe } from '../common/zod.pipe.js';
import type { MerchantCaller } from '../merchants/merchant-api-keys.service.js';
import { Caller, MerchantApi } from '../payments/merchant-key.guard.js';
import { CheckoutService } from './checkout.service.js';
import { LIMITS, RateLimit } from '../rate-limit/rate-limit.js';

/** Merchant API: create and read hosted checkout sessions. */
@Controller('v1/checkout/sessions')
@MerchantApi('checkout')
export class MerchantCheckoutController {
  constructor(private readonly checkout: CheckoutService) {}

  @Post()
  async create(
    @Caller() caller: MerchantCaller,
    @Headers('idempotency-key') rawKey: string | undefined,
    @Body(new ZodPipe(createCheckoutSessionSchema)) body: z.output<typeof createCheckoutSessionSchema>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const key = idempotencyKeySchema.safeParse(rawKey);
    if (!key.success) throw apiError(400, 'VALIDATION_FAILED', 'Send an Idempotency-Key header (1–255 characters), unique per checkout');
    const { session, replayed } = await this.checkout.create(caller, body, key.data);
    void reply.status(replayed ? 200 : 201).header('idempotent-replayed', String(replayed));
    return session;
  }

  @Get(':id')
  get(@Caller() caller: MerchantCaller, @Param('id') id: string) {
    return this.checkout.getForMerchant(caller, id);
  }
}

/**
 * The hosted page's API (pay.payvo.io via its /api proxy). No login: the unguessable session id
 * is the capability, as with any hosted payment page. Responses never include merchant secrets.
 */
@Controller('checkout/sessions')
@Public()
@RateLimit(...LIMITS.publicPage)
export class HostedCheckoutController {
  constructor(private readonly checkout: CheckoutService) {}

  @Get(':id')
  get(@Param('id') id: string, @Res({ passthrough: true }) reply: FastifyReply) {
    void reply.header('cache-control', 'no-store');
    return this.checkout.publicView(id);
  }

  /** The outcome for client SDKs (served to them as pay.payvo.io/sdk/v1/sessions/:id). */
  @Get(':id/result')
  result(@Param('id') id: string, @Res({ passthrough: true }) reply: FastifyReply) {
    void reply.header('cache-control', 'no-store');
    return this.checkout.sdkResult(id);
  }

  @Post(':id/payments')
  @HttpCode(200)
  start(@Param('id') id: string, @Body(new ZodPipe(startCheckoutPaymentSchema)) body: StartCheckoutPayment) {
    return this.checkout.startPayment(id, body);
  }

  @Post(':id/payments/:paymentId/sync')
  @HttpCode(200)
  sync(@Param('id') id: string, @Param('paymentId') paymentId: string) {
    return this.checkout.sync(id, paymentId);
  }

  @Post(':id/payments/:paymentId/simulate')
  @HttpCode(200)
  simulate(@Param('id') id: string, @Param('paymentId') paymentId: string, @Body(new ZodPipe(simulateOutcomeSchema)) body: SimulateOutcome) {
    return this.checkout.simulate(id, paymentId, body);
  }
}

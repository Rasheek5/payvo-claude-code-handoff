import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  adminMandateQuerySchema,
  authoriseMandateSchema,
  cancelMandateSchema,
  createMandateSchema,
  idempotencyKeySchema,
  mandateListQuerySchema,
  simulateMandateSchema,
  type AdminMandateQuery,
  type MandateListQuery,
} from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, PanelMerchant, Public, RequireMerchantPermission, RequirePermission, type AuthContext } from '../auth/guards.js';
import { apiError } from '../common/errors.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import type { MerchantCaller } from '../merchants/merchant-api-keys.service.js';
import { Caller, MerchantApi } from '../payments/merchant-key.guard.js';
import { MandatesService } from './mandates.service.js';
import { LIMITS, RateLimit } from '../rate-limit/rate-limit.js';

/** Public merchant API: POST /v1/mandates, then charge with POST /v1/payments {method, mandateId}. */
@Controller('v1/mandates')
@MerchantApi('mandates')
export class PublicMandatesController {
  constructor(private readonly mandates: MandatesService) {}

  @Post()
  async create(
    @Caller() caller: MerchantCaller,
    @Headers('idempotency-key') rawKey: string | undefined,
    @Body(new ZodPipe(createMandateSchema)) body: z.output<typeof createMandateSchema>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const key = idempotencyKeySchema.safeParse(rawKey);
    if (!key.success) throw apiError(400, 'VALIDATION_FAILED', 'Send an Idempotency-Key header (1–255 characters), unique per mandate');
    const { mandate, replayed } = await this.mandates.create(caller, body, key.data);
    void reply.status(replayed ? 200 : 201).header('idempotent-replayed', String(replayed));
    return mandate;
  }

  @Get()
  list(@Caller() caller: MerchantCaller, @Query(new ZodPipe(mandateListQuerySchema)) q: MandateListQuery) {
    return this.mandates.list(caller, q);
  }

  @Get(':id')
  get(@Caller() caller: MerchantCaller, @Param('id') id: string) {
    return this.mandates.get(caller, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@Caller() caller: MerchantCaller, @Param('id') id: string) {
    return this.mandates.cancelForMerchant(caller, id);
  }
}

@Controller('admin/mandates')
export class AdminMandatesController {
  constructor(private readonly mandates: MandatesService) {}

  @RequirePermission('mandates', 'view')
  @Get()
  list(@Query(new ZodPipe(adminMandateQuerySchema)) q: AdminMandateQuery) {
    return this.mandates.adminList(q);
  }

  @RequirePermission('mandates', 'edit')
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body(new ZodPipe(cancelMandateSchema)) body: z.output<typeof cancelMandateSchema>, @Meta() meta: RequestMeta) {
    return this.mandates.cancelFromPanel(id, body.reason, actorFor(auth.user), meta);
  }
}

/** Merchant panel → Mandates: the signed-in merchant's mandates. */
@Controller('merchant/mandates')
export class MerchantMandatesController {
  constructor(private readonly mandates: MandatesService) {}

  @RequireMerchantPermission('mandates', 'view')
  @Get()
  list(@PanelMerchant() merchantId: string, @Query(new ZodPipe(adminMandateQuerySchema)) q: AdminMandateQuery) {
    return this.mandates.adminList({ ...q, merchantId });
  }

  @RequireMerchantPermission('mandates', 'edit')
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentAuth() auth: AuthContext,
    @PanelMerchant() merchantId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(cancelMandateSchema)) body: z.output<typeof cancelMandateSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.mandates.cancelFromPanel(id, body.reason, actorFor(auth.user), meta, merchantId);
  }
}

/** Hosted authorisation page (pay.payvo.io/m/:id). No login: the unguessable mandate id is the credential. */
@Controller('mandates')
@Public()
@RateLimit(...LIMITS.publicPage)
export class HostedMandatesController {
  constructor(private readonly mandates: MandatesService) {}

  @Get(':id')
  view(@Param('id') id: string) {
    return this.mandates.publicView(id);
  }

  @Post(':id/authorise')
  @HttpCode(200)
  authorise(@Param('id') id: string, @Body(new ZodPipe(authoriseMandateSchema)) body: z.output<typeof authoriseMandateSchema>) {
    return this.mandates.authorise(id, body.bank);
  }

  @Post(':id/sync')
  @HttpCode(200)
  sync(@Param('id') id: string) {
    return this.mandates.sync(id);
  }

  @Post(':id/simulate')
  @HttpCode(200)
  simulate(@Param('id') id: string, @Body(new ZodPipe(simulateMandateSchema)) body: z.output<typeof simulateMandateSchema>) {
    return this.mandates.simulate(id, body.outcome);
  }
}

import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Post, Put, Query, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  applicationDecisionSchema,
  applicationListQuerySchema,
  kycDocumentTypeSchema,
  kycFileNameSchema,
  saveStepSchema,
  savedStepSchema,
  submitApplicationSchema,
  websiteCheckRequestSchema,
  type ApplicationDecision,
  type ApplicationListQuery,
  type KycDocumentType,
  type SavedStep,
} from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, RequirePermission, RequireSession, type AuthContext } from '../auth/guards.js';
import { apiError } from '../common/errors.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { ApplicationsService } from './applications.service.js';
import { OnboardingService } from './onboarding.service.js';
import { LIMITS, RateLimit } from '../rate-limit/rate-limit.js';

/** Merchant onboarding (merchant.payvo.io). The signed-in user's own merchant only. */
@Controller('merchant/onboarding')
@RequireSession('merchant')
export class MerchantOnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  @Get()
  view(@CurrentAuth() auth: AuthContext) {
    return this.onboarding.view(auth.user);
  }

  @Put('steps/:step')
  save(
    @CurrentAuth() auth: AuthContext,
    @Param('step', new ZodPipe(savedStepSchema)) step: SavedStep,
    @Body(new ZodPipe(saveStepSchema)) body: z.output<typeof saveStepSchema>,
  ) {
    return this.onboarding.saveStep(auth.user, step, body.data);
  }

  /** Raw file bytes; Content-Type must be application/pdf, image/jpeg or image/png (max 10 MB). */
  @RateLimit(...LIMITS.upload)
  @Post('documents/:type/files')
  upload(
    @CurrentAuth() auth: AuthContext,
    @Param('type', new ZodPipe(kycDocumentTypeSchema)) type: KycDocumentType,
    @Query('name') rawName: string | undefined,
    @Headers('content-type') contentType: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
  ) {
    const name = kycFileNameSchema.safeParse(rawName);
    if (!name.success) throw apiError(400, 'VALIDATION_FAILED', 'Send the file name as ?name=');
    if (!Buffer.isBuffer(body)) throw apiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Upload a PDF, JPG or PNG file');
    return this.onboarding.upload(auth.user, type, name.data, (contentType ?? '').split(';')[0]!.trim(), body, meta);
  }

  @Delete('files/:id')
  @HttpCode(204)
  async remove(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Meta() meta: RequestMeta) {
    await this.onboarding.removeFile(auth.user, id, meta);
  }

  @Post('website-check')
  @HttpCode(200)
  checkWebsite(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(websiteCheckRequestSchema)) body: z.output<typeof websiteCheckRequestSchema>) {
    return this.onboarding.checkWebsite(auth.user, body.url);
  }

  @Post('submit')
  @HttpCode(200)
  submit(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(submitApplicationSchema)) _body: unknown, @Meta() meta: RequestMeta) {
    return this.onboarding.submit(auth.user, meta);
  }
}

/** Admin review: Confirmations → Applications. */
@Controller('admin/applications')
export class ApplicationsController {
  constructor(private readonly applications: ApplicationsService) {}

  @RequirePermission('confirmations', 'view')
  @Get()
  list(@Query(new ZodPipe(applicationListQuerySchema)) q: ApplicationListQuery) {
    return this.applications.list(q);
  }

  // Applications hold ID numbers, bank details and identity documents: reviewers only.
  @RequirePermission('confirmations', 'edit')
  @Get(':merchantId')
  get(@CurrentAuth() auth: AuthContext, @Param('merchantId') merchantId: string, @Meta() meta: RequestMeta) {
    return this.applications.get(merchantId, actorFor(auth.user), meta);
  }

  /** Decrypted KYC file, always as a download (never rendered inline on our origin). */
  @RequirePermission('confirmations', 'edit')
  @Get(':merchantId/files/:fileId')
  async file(
    @CurrentAuth() auth: AuthContext,
    @Param('merchantId') merchantId: string,
    @Param('fileId') fileId: string,
    @Meta() meta: RequestMeta,
    @Res() reply: FastifyReply,
  ) {
    const { file, bytes } = await this.applications.file(merchantId, fileId, actorFor(auth.user), meta);
    const ascii = file.fileName.replace(/[^\x20-\x7e]|["\\]/g, '_');
    await reply
      .header('content-type', file.contentType)
      .header('content-disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`)
      .header('cache-control', 'no-store')
      .header('x-content-type-options', 'nosniff')
      .send(bytes);
  }

  @RequirePermission('confirmations', 'edit')
  @Post(':merchantId/decision')
  @HttpCode(200)
  decide(
    @CurrentAuth() auth: AuthContext,
    @Param('merchantId') merchantId: string,
    @Body(new ZodPipe(applicationDecisionSchema)) body: ApplicationDecision,
    @Meta() meta: RequestMeta,
  ) {
    return this.applications.decide(merchantId, body, actorFor(auth.user), meta);
  }
}

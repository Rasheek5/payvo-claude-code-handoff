import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Post, Put, Query, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  canMerchant,
  contactSchema,
  profileChangeDecisionSchema,
  profileChangeInputSchema,
  profileChangeListQuerySchema,
  type ContactDetails,
  type ProfileChangeDecision,
  type ProfileChangeInput,
} from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, PanelMerchant, Public, RequireMerchantPermission, RequirePermission, type AuthContext, RequireStepUp } from '../auth/guards.js';
import { apiError, notFound } from '../common/errors.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { ProfileService } from './profile.service.js';
import { LIMITS, RateLimit } from '../rate-limit/rate-limit.js';

/** Merchant panel → Business Profile. */
@Controller('merchant/profile')
export class MerchantProfileController {
  constructor(private readonly profile: ProfileService) {}

  @RequireMerchantPermission('profile', 'view')
  @Get()
  get(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string) {
    const editor = !!auth.user.merchantRole && canMerchant(auth.user.merchantRole.permissions, 'profile', 'edit');
    return this.profile.get(merchantId, { masked: !editor });
  }

  @RequireMerchantPermission('profile', 'edit')
  @Put('contact')
  @HttpCode(204)
  contact(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string, @Body(new ZodPipe(contactSchema)) body: ContactDetails, @Meta() meta: RequestMeta) {
    return this.profile.updateContact(merchantId, body, actorFor(auth.user), meta);
  }

  /** Raw image bytes with Content-Type image/png or image/jpeg (max 200 KB). */
  @RequireMerchantPermission('profile', 'edit')
  @RateLimit(...LIMITS.upload)
  @Post('logo')
  logo(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string, @Headers('content-type') contentType: string | undefined, @Body() body: unknown, @Meta() meta: RequestMeta) {
    if (!Buffer.isBuffer(body)) throw apiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Upload a PNG or JPG image');
    return this.profile.setLogo(merchantId, (contentType ?? '').split(';')[0]!.trim(), body, actorFor(auth.user), meta);
  }

  @RequireMerchantPermission('profile', 'edit')
  @Delete('logo')
  @HttpCode(204)
  removeLogo(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string, @Meta() meta: RequestMeta) {
    return this.profile.removeLogo(merchantId, actorFor(auth.user), meta);
  }

  @RequireMerchantPermission('profile', 'edit')
  @RequireStepUp()
  @Post('changes')
  request(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string, @Body(new ZodPipe(profileChangeInputSchema)) body: ProfileChangeInput, @Meta() meta: RequestMeta) {
    return this.profile.requestChange(merchantId, body, actorFor(auth.user), meta);
  }

  @RequireMerchantPermission('profile', 'edit')
  @Delete('changes/:id')
  @HttpCode(204)
  withdraw(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string, @Param('id') id: string, @Meta() meta: RequestMeta) {
    return this.profile.withdraw(merchantId, id, actorFor(auth.user), meta);
  }
}

/** A merchant's logo, for hosted checkout and the panels. Versioned URLs, so it caches for a day. */
@Controller('public/merchants')
@RateLimit(...LIMITS.publicPage)
export class MerchantLogoController {
  constructor(private readonly profile: ProfileService) {}

  @Public()
  @Get(':merchantId/logo')
  async logo(@Param('merchantId') merchantId: string, @Res({ passthrough: true }) reply: FastifyReply) {
    const logo = await this.profile.logo(merchantId);
    if (!logo) throw notFound('Logo');
    void reply
      .header('content-type', logo.contentType)
      .header('cache-control', 'public, max-age=86400')
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'");
    return logo.bytes;
  }
}

/** Admin → Confirmations → Profile changes. */
@Controller('admin/profile-changes')
export class AdminProfileChangesController {
  constructor(private readonly profile: ProfileService) {}

  @RequirePermission('confirmations', 'view')
  @Get()
  list(@Query(new ZodPipe(profileChangeListQuerySchema)) q: z.output<typeof profileChangeListQuerySchema>) {
    return this.profile.list(q.status);
  }

  @RequirePermission('confirmations', 'edit')
  @RequireStepUp()
  @Post(':id/decision')
  @HttpCode(204)
  decide(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body(new ZodPipe(profileChangeDecisionSchema)) body: ProfileChangeDecision, @Meta() meta: RequestMeta) {
    return this.profile.decide(id, body, actorFor(auth.user), meta);
  }
}

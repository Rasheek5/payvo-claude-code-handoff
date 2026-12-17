import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { customerLookupSchema } from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, PanelMerchant, RequireMerchantPermission, RequirePermission, RequireStepUp, type AuthContext } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { PrivacyService } from './privacy.service.js';

type Lookup = z.output<typeof customerLookupSchema>;

/** Staff: a customer's data across every merchant (requests that reach Payvo directly). */
@Controller('admin/privacy')
export class AdminPrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @RequirePermission('settings', 'view')
  @Get('retention')
  retention() {
    return this.privacy.retention();
  }

  @RequirePermission('settings', 'edit')
  @Post('customers/lookup')
  @HttpCode(200)
  lookup(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(customerLookupSchema)) body: Lookup, @Meta() meta: RequestMeta) {
    return this.privacy.find(actorFor(auth.user), body.email, null, meta);
  }

  @RequirePermission('settings', 'edit')
  @RequireStepUp()
  @Post('customers/erase')
  @HttpCode(200)
  erase(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(customerLookupSchema)) body: Lookup, @Meta() meta: RequestMeta) {
    return this.privacy.erase(actorFor(auth.user), body.email, null, meta);
  }
}

/** A merchant's team: its own customers only. */
@Controller('merchant/privacy')
export class MerchantPrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @RequireMerchantPermission('settings', 'view')
  @Get('retention')
  retention() {
    return this.privacy.retention();
  }

  @RequireMerchantPermission('settings', 'edit')
  @Post('customers/lookup')
  @HttpCode(200)
  lookup(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string, @Body(new ZodPipe(customerLookupSchema)) body: Lookup, @Meta() meta: RequestMeta) {
    return this.privacy.find(actorFor(auth.user), body.email, merchantId, meta);
  }

  @RequireMerchantPermission('settings', 'edit')
  @RequireStepUp()
  @Post('customers/erase')
  @HttpCode(200)
  erase(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string, @Body(new ZodPipe(customerLookupSchema)) body: Lookup, @Meta() meta: RequestMeta) {
    return this.privacy.erase(actorFor(auth.user), body.email, merchantId, meta);
  }
}

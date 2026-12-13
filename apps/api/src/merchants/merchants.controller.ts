import { Body, Controller, Post } from '@nestjs/common';
import { merchantInviteBodySchema, type MerchantInviteBody } from '@payvo/schemas';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, RequirePermission, type AuthContext } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { MerchantInvitesService } from './merchant-invites.service.js';

@Controller('admin/merchants')
export class MerchantsController {
  constructor(private readonly invites: MerchantInvitesService) {}

  @RequirePermission('merchants', 'edit')
  @Post('invites')
  invite(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(merchantInviteBodySchema)) body: MerchantInviteBody, @Meta() meta: RequestMeta) {
    return this.invites.invite(actorFor(auth.user), body, meta);
  }
}

import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import {
  merchantApiKeyCreateSchema,
  merchantInviteBodySchema,
  merchantListQuerySchema,
  type MerchantInviteBody,
} from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, RequirePermission, type AuthContext } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { MerchantApiKeysService } from './merchant-api-keys.service.js';
import { MerchantInvitesService } from './merchant-invites.service.js';
import { MerchantsService } from './merchants.service.js';

@Controller('admin/merchants')
export class MerchantsController {
  constructor(
    private readonly invites: MerchantInvitesService,
    private readonly merchants: MerchantsService,
    private readonly apiKeys: MerchantApiKeysService,
  ) {}

  @RequirePermission('merchants', 'view')
  @Get()
  list(@Query(new ZodPipe(merchantListQuerySchema)) q: z.output<typeof merchantListQuerySchema>) {
    return this.merchants.list(q.status);
  }

  @RequirePermission('merchants', 'edit')
  @Post('invites')
  invite(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(merchantInviteBodySchema)) body: MerchantInviteBody, @Meta() meta: RequestMeta) {
    return this.invites.invite(actorFor(auth.user), body, meta);
  }

  @RequirePermission('merchants', 'view')
  @Get(':id')
  get(@Param('id') id: string) {
    return this.merchants.get(id);
  }

  // API keys hand out access to a merchant's account, so they use the stricter apiKeys permission.
  @RequirePermission('apiKeys', 'view')
  @Get(':id/api-keys')
  listKeys(@Param('id') id: string) {
    return this.apiKeys.list(id);
  }

  @RequirePermission('apiKeys', 'edit')
  @Post(':id/api-keys')
  createKey(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(merchantApiKeyCreateSchema)) body: z.output<typeof merchantApiKeyCreateSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.apiKeys.create(actorFor(auth.user), id, body, meta);
  }

  @RequirePermission('apiKeys', 'edit')
  @Delete(':id/api-keys/:keyId')
  revokeKey(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Param('keyId') keyId: string, @Meta() meta: RequestMeta) {
    return this.apiKeys.revoke(actorFor(auth.user), id, keyId, meta);
  }
}

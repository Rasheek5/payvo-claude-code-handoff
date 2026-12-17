import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  merchantAccountCreateSchema,
  merchantAccountUpdateSchema,
  merchantApiKeyCreateSchema,
  merchantInviteBodySchema,
  merchantListQuerySchema,
  type MerchantInviteBody,
} from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, PanelMerchant, RequireMerchantPermission, RequirePermission, type AuthContext, RequireStepUp } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { MerchantAccountsService } from './merchant-accounts.service.js';
import { MerchantApiKeysService } from './merchant-api-keys.service.js';
import { MerchantInvitesService } from './merchant-invites.service.js';
import { MerchantsService } from './merchants.service.js';

@Controller('admin/merchants')
export class MerchantsController {
  constructor(
    private readonly invites: MerchantInvitesService,
    private readonly merchants: MerchantsService,
    private readonly apiKeys: MerchantApiKeysService,
    private readonly accounts: MerchantAccountsService,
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

  @RequirePermission('merchants', 'view')
  @Get(':id/accounts')
  listAccounts(@Param('id') id: string) {
    return this.accounts.list(id);
  }

  @RequirePermission('merchants', 'edit')
  @Post(':id/accounts')
  createAccount(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(merchantAccountCreateSchema)) body: z.output<typeof merchantAccountCreateSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.accounts.create(actorFor(auth.user), id, body, meta);
  }

  @RequirePermission('merchants', 'edit')
  @Patch(':id/accounts/:accountId')
  updateAccount(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Param('accountId') accountId: string,
    @Body(new ZodPipe(merchantAccountUpdateSchema)) body: z.output<typeof merchantAccountUpdateSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.accounts.update(actorFor(auth.user), id, accountId, body, meta);
  }

  // API keys hand out access to a merchant's account, so they use the stricter apiKeys permission.
  @RequirePermission('apiKeys', 'view')
  @Get(':id/api-keys')
  listKeys(@Param('id') id: string) {
    return this.apiKeys.list(id);
  }

  @RequirePermission('apiKeys', 'edit')
  @RequireStepUp()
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

/** Merchant panel → API Keys: the signed-in merchant issues and revokes its own keys. */
@Controller('merchant/api-keys')
export class MerchantApiKeysController {
  constructor(
    private readonly apiKeys: MerchantApiKeysService,
    private readonly accounts: MerchantAccountsService,
  ) {}

  @RequireMerchantPermission('apiKeys', 'view')
  @Get()
  list(@PanelMerchant() merchantId: string) {
    return this.apiKeys.list(merchantId, { staffNames: false });
  }

  @RequireMerchantPermission('apiKeys', 'view')
  @Get('accounts')
  accountOptions(@PanelMerchant() merchantId: string) {
    return this.accounts.options(merchantId);
  }

  @RequireMerchantPermission('apiKeys', 'edit')
  @RequireStepUp()
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @PanelMerchant() merchantId: string,
    @Body(new ZodPipe(merchantApiKeyCreateSchema)) body: z.output<typeof merchantApiKeyCreateSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.apiKeys.create(actorFor(auth.user), merchantId, body, meta);
  }

  @RequireMerchantPermission('apiKeys', 'edit')
  @Delete(':keyId')
  revoke(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string, @Param('keyId') keyId: string, @Meta() meta: RequestMeta) {
    return this.apiKeys.revoke(actorFor(auth.user), merchantId, keyId, meta);
  }
}

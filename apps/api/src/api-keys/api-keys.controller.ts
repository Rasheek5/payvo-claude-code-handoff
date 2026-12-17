import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { apiKeyCreateSchema, apiKeyQuerySchema, type ApiKeyType } from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, RequirePermission, type AuthContext, RequireStepUp } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { ApiKeysService } from './api-keys.service.js';

@Controller('admin/api-keys')
export class ApiKeysController {
  constructor(private readonly keys: ApiKeysService) {}

  @RequirePermission('apiKeys', 'view')
  @Get()
  list(@Query(new ZodPipe(apiKeyQuerySchema)) q: { type?: ApiKeyType }) {
    return this.keys.list(q.type);
  }

  @RequirePermission('apiKeys', 'edit')
  @RequireStepUp()
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(apiKeyCreateSchema)) body: z.output<typeof apiKeyCreateSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.keys.create(actorFor(auth.user), body, meta);
  }

  @RequirePermission('apiKeys', 'edit')
  @Post(':id/revoke')
  @HttpCode(200)
  revoke(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Meta() meta: RequestMeta) {
    return this.keys.revoke(actorFor(auth.user), id, meta);
  }

  @RequirePermission('apiKeys', 'edit')
  @RequireStepUp()
  @Post(':id/rotate')
  @HttpCode(200)
  rotate(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Meta() meta: RequestMeta) {
    return this.keys.rotate(actorFor(auth.user), id, meta);
  }
}

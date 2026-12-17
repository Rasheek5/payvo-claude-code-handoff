import { Body, Controller, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { payoutDefaultSchema, payoutProviderCreateSchema, payoutProviderUpdateSchema, type PayoutDefaultInput } from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, RequirePermission, type AuthContext, RequireStepUp } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { PayoutProvidersService } from './payout-providers.service.js';

/** Admin → Settlements → Payout providers. Finance (settlements edit) sets them up. */
@Controller('admin/payout-providers')
export class PayoutProvidersController {
  constructor(private readonly providers: PayoutProvidersService) {}

  @RequirePermission('settlements', 'view')
  @Get()
  list() {
    return this.providers.list();
  }

  @RequirePermission('settlements', 'edit')
  @RequireStepUp()
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(payoutProviderCreateSchema)) body: z.output<typeof payoutProviderCreateSchema>, @Meta() meta: RequestMeta) {
    return this.providers.create(actorFor(auth.user), body, meta);
  }

  @RequirePermission('settlements', 'edit')
  @RequireStepUp()
  @Patch(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(payoutProviderUpdateSchema)) body: z.output<typeof payoutProviderUpdateSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.providers.update(actorFor(auth.user), id, body, meta);
  }

  /** The provider preselected for a mode and currency; providerId null = manual transfer. */
  @RequirePermission('settlements', 'edit')
  @Put('defaults')
  setDefault(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(payoutDefaultSchema)) body: PayoutDefaultInput, @Meta() meta: RequestMeta) {
    return this.providers.setDefault(actorFor(auth.user), body, meta);
  }
}

import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import { vendorCreateSchema, vendorCredentialCreateSchema, vendorFeesUpdateSchema, vendorUpdateSchema } from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, RequirePermission, type AuthContext, RequireStepUp } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { VendorCredentialsService } from './vendor-credentials.service.js';
import { VendorsService } from './vendors.service.js';

@Controller('admin/vendors')
export class VendorsController {
  constructor(
    private readonly vendors: VendorsService,
    private readonly credentials: VendorCredentialsService,
  ) {}

  @RequirePermission('vendors', 'view')
  @Get()
  list() {
    return this.vendors.list();
  }

  @RequirePermission('vendors', 'edit')
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(vendorCreateSchema)) body: z.output<typeof vendorCreateSchema>, @Meta() meta: RequestMeta) {
    return this.vendors.create(actorFor(auth.user), body, meta);
  }

  @RequirePermission('vendors', 'view')
  @Get(':id')
  get(@Param('id') id: string) {
    return this.vendors.get(id);
  }

  @RequirePermission('vendors', 'edit')
  @Patch(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(vendorUpdateSchema)) body: z.output<typeof vendorUpdateSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.vendors.update(actorFor(auth.user), id, body, meta);
  }

  @RequirePermission('vendors', 'edit')
  @Put(':id/fees')
  setFees(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(vendorFeesUpdateSchema)) body: z.output<typeof vendorFeesUpdateSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.vendors.setFees(actorFor(auth.user), id, body, meta);
  }

  @RequirePermission('vendors', 'edit')
  @RequireStepUp()
  @Post(':id/credentials')
  addCredential(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(vendorCredentialCreateSchema)) body: z.output<typeof vendorCredentialCreateSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.credentials.add(actorFor(auth.user), id, body, meta);
  }

  @RequirePermission('vendors', 'edit')
  @Post(':id/credentials/:credentialId/revoke')
  @HttpCode(200)
  revokeCredential(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Param('credentialId') credentialId: string, @Meta() meta: RequestMeta) {
    return this.credentials.revoke(actorFor(auth.user), id, credentialId, meta);
  }

  /** Makes an outbound call with the stored secret, so it needs edit rights. */
  @RequirePermission('vendors', 'edit')
  @Post(':id/credentials/:credentialId/check')
  @HttpCode(200)
  checkCredential(@Param('id') id: string, @Param('credentialId') credentialId: string) {
    return this.credentials.check(id, credentialId);
  }
}

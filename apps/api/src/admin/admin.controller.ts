import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import {
  adminInviteBodySchema,
  auditLogQuerySchema,
  merchantInviteBodySchema,
  type AdminInviteBody,
  type AuditLogQuery,
  type MerchantInviteBody,
} from '@payvo/schemas';
import { AuditService } from '../audit/audit.service.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, RequirePermission, type AuthContext } from '../auth/guards.js';
import { InvitesService } from './invites.service.js';

@Controller('admin')
export class AdminController {
  constructor(
    private readonly invites: InvitesService,
    private readonly audit: AuditService,
  ) {}

  @RequirePermission('team', 'edit')
  @Post('team/invites')
  inviteAdmin(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(adminInviteBodySchema)) body: AdminInviteBody, @Meta() meta: RequestMeta) {
    return this.invites.inviteAdmin(actorFor(auth.user), body, meta);
  }

  @RequirePermission('merchants', 'edit')
  @Post('merchants/invites')
  inviteMerchant(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(merchantInviteBodySchema)) body: MerchantInviteBody,
    @Meta() meta: RequestMeta,
  ) {
    return this.invites.inviteMerchant(actorFor(auth.user), body, meta);
  }

  @RequirePermission('audit', 'view')
  @Get('audit-log')
  auditLog(@Query(new ZodPipe(auditLogQuerySchema)) q: AuditLogQuery) {
    return this.audit.list(q);
  }
}

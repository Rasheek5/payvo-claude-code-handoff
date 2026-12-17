import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  merchantMemberInviteSchema,
  merchantMemberUpdateSchema,
  merchantRoleInputSchema,
  type MerchantMemberInvite,
  type MerchantMemberUpdate,
} from '@payvo/schemas';
import type { z } from 'zod';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, PanelMerchant, RequireMerchantPermission, type AuthContext, RequireStepUp } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { MerchantRolesService } from './merchant-roles.service.js';
import { MerchantTeamService, type TeamManager } from './merchant-team.service.js';

type RoleInput = z.output<typeof merchantRoleInputSchema>;

const managerOf = (auth: AuthContext, merchantId: string): TeamManager => ({
  actor: actorFor(auth.user),
  merchantId,
  isOwner: auth.user.merchantRole?.isOwner ?? false,
  name: auth.user.fullName ?? auth.user.email,
});

/** Merchant panel → Team & Roles: the signed-in merchant's people. */
@Controller('merchant/team')
export class MerchantTeamController {
  constructor(private readonly team: MerchantTeamService) {}

  @RequireMerchantPermission('team', 'view')
  @Get()
  list(@PanelMerchant() merchantId: string) {
    return this.team.list(merchantId);
  }

  @RequireMerchantPermission('team', 'edit')
  @RequireStepUp()
  @Post('invites')
  invite(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string, @Body(new ZodPipe(merchantMemberInviteSchema)) body: MerchantMemberInvite, @Meta() meta: RequestMeta) {
    return this.team.invite(managerOf(auth, merchantId), body, meta);
  }

  @RequireMerchantPermission('team', 'edit')
  @RequireStepUp()
  @Patch(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @PanelMerchant() merchantId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(merchantMemberUpdateSchema)) body: MerchantMemberUpdate,
    @Meta() meta: RequestMeta,
  ) {
    return this.team.update(managerOf(auth, merchantId), id, body, meta);
  }

  @RequireMerchantPermission('team', 'edit')
  @Post(':id/invite/resend')
  @HttpCode(200)
  resendInvite(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string, @Param('id') id: string, @Meta() meta: RequestMeta) {
    return this.team.resendInvite(managerOf(auth, merchantId), id, meta);
  }

  @RequireMerchantPermission('team', 'edit')
  @Delete(':id/invite')
  @HttpCode(204)
  async revokeInvite(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string, @Param('id') id: string, @Meta() meta: RequestMeta) {
    await this.team.revokeInvite(managerOf(auth, merchantId), id, meta);
  }
}

/** Merchant panel → Team & Roles: the merchant's own roles. */
@Controller('merchant/roles')
export class MerchantRolesController {
  constructor(private readonly roles: MerchantRolesService) {}

  @RequireMerchantPermission('team', 'view')
  @Get()
  list(@PanelMerchant() merchantId: string) {
    return this.roles.list(merchantId);
  }

  @RequireMerchantPermission('team', 'edit')
  @RequireStepUp()
  @Post()
  create(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string, @Body(new ZodPipe(merchantRoleInputSchema)) body: RoleInput, @Meta() meta: RequestMeta) {
    return this.roles.create(actorFor(auth.user), merchantId, body, meta);
  }

  @RequireMerchantPermission('team', 'edit')
  @RequireStepUp()
  @Patch(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @PanelMerchant() merchantId: string,
    @Param('id') id: string,
    @Body(new ZodPipe(merchantRoleInputSchema)) body: RoleInput,
    @Meta() meta: RequestMeta,
  ) {
    return this.roles.update(actorFor(auth.user), merchantId, id, body, meta);
  }

  @RequireMerchantPermission('team', 'edit')
  @RequireStepUp()
  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentAuth() auth: AuthContext, @PanelMerchant() merchantId: string, @Param('id') id: string, @Meta() meta: RequestMeta) {
    await this.roles.remove(actorFor(auth.user), merchantId, id, meta);
  }
}

import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  adminInviteBodySchema,
  teamMemberUpdateSchema,
  teamQuerySchema,
  type AdminInviteBody,
  type TeamMemberUpdate,
  type TeamQuery,
} from '@payvo/schemas';
import { actorFor } from '../auth/auth.service.js';
import { CurrentAuth, RequirePermission, type AuthContext, RequireStepUp } from '../auth/guards.js';
import { Meta, type RequestMeta } from '../common/request-meta.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { TeamService } from './team.service.js';

@Controller('admin/team')
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @RequirePermission('team', 'view')
  @Get()
  list(@Query(new ZodPipe(teamQuerySchema)) q: TeamQuery) {
    return this.team.list(q);
  }

  @RequirePermission('team', 'edit')
  @RequireStepUp()
  @Post('invites')
  invite(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(adminInviteBodySchema)) body: AdminInviteBody, @Meta() meta: RequestMeta) {
    return this.team.invite(actorFor(auth.user), body, meta);
  }

  @RequirePermission('team', 'edit')
  @RequireStepUp()
  @Patch(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodPipe(teamMemberUpdateSchema)) body: TeamMemberUpdate,
    @Meta() meta: RequestMeta,
  ) {
    return this.team.update(actorFor(auth.user), id, body, meta);
  }

  @RequirePermission('team', 'edit')
  @Post(':id/invite/resend')
  @HttpCode(200)
  resendInvite(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Meta() meta: RequestMeta) {
    return this.team.resendInvite(actorFor(auth.user), id, meta);
  }

  @RequirePermission('team', 'edit')
  @Delete(':id/invite')
  @HttpCode(204)
  async revokeInvite(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Meta() meta: RequestMeta) {
    await this.team.revokeInvite(actorFor(auth.user), id, meta);
  }
}

import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MerchantRolesController, MerchantTeamController } from './merchant-team.controller.js';
import { MerchantRolesService } from './merchant-roles.service.js';
import { MerchantTeamService } from './merchant-team.service.js';

/** Merchant panel → Team & Roles. */
@Module({ imports: [AuthModule], controllers: [MerchantTeamController, MerchantRolesController], providers: [MerchantTeamService, MerchantRolesService] })
export class MerchantTeamModule {}

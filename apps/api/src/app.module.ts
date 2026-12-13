import { Module } from '@nestjs/common';
import { ApiKeysModule } from './api-keys/api-keys.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CoreModule } from './core/core.module.js';
import { HealthController } from './health.controller.js';
import { MerchantsModule } from './merchants/merchants.module.js';
import { TeamModule } from './team/team.module.js';

@Module({
  imports: [CoreModule, AuthModule, TeamModule, MerchantsModule, ApiKeysModule, AuditModule],
  controllers: [HealthController],
})
export class AppModule {}

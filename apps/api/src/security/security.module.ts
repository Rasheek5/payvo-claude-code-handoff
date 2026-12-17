import { Global, Module } from '@nestjs/common';
import { SecurityAlerts } from './security-alerts.service.js';

@Global()
@Module({ providers: [SecurityAlerts], exports: [SecurityAlerts] })
export class SecurityModule {}

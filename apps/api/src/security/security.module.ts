import { Global, Module } from '@nestjs/common';
import { KeyRotation } from '../secrets/key-rotation.service.js';
import { SecurityAlerts } from './security-alerts.service.js';

@Global()
@Module({ providers: [SecurityAlerts, KeyRotation], exports: [SecurityAlerts, KeyRotation] })
export class SecurityModule {}

import { Module } from '@nestjs/common';
import { AuditController } from './audit.controller.js';

/** AuditService itself lives in CoreModule (every feature writes to it); this module serves the log. */
@Module({ controllers: [AuditController] })
export class AuditModule {}

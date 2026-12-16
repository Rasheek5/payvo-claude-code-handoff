import { Controller, Get, Query } from '@nestjs/common';
import { auditLogQuerySchema, type AuditLogQuery } from '@payvo/schemas';
import { PanelMerchant, RequireMerchantPermission, RequirePermission } from '../auth/guards.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { AuditService } from './audit.service.js';

@Controller('admin/audit-log')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @RequirePermission('audit', 'view')
  @Get()
  list(@Query(new ZodPipe(auditLogQuerySchema)) q: AuditLogQuery) {
    return this.audit.list(q);
  }
}

/** Merchant panel → Audit Log: what the merchant's team did, and what Payvo did on its account. */
@Controller('merchant/audit-log')
export class MerchantAuditController {
  constructor(private readonly audit: AuditService) {}

  @RequireMerchantPermission('audit', 'view')
  @Get()
  list(@PanelMerchant() merchantId: string, @Query(new ZodPipe(auditLogQuerySchema)) q: AuditLogQuery) {
    return this.audit.list(q, merchantId);
  }
}

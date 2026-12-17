import { Injectable } from '@nestjs/common';
import type { AutoApproveSettings } from '@payvo/schemas';
import { AuditService, type Actor } from '../audit/audit.service.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AUTO_APPROVE_KEY, readAutoApprove } from './auto-approve.js';

/** Admin → Confirmations → Payments: the auto-approve switch and its limits. Changes are audited. */
@Injectable()
export class RiskSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  get(): Promise<AutoApproveSettings> {
    return readAutoApprove(this.prisma);
  }

  async update(input: AutoApproveSettings, actor: Actor, meta: RequestMeta): Promise<AutoApproveSettings> {
    await this.prisma.$transaction(async (tx) => {
      const before = await readAutoApprove(tx);
      await tx.platformSetting.upsert({
        where: { key: AUTO_APPROVE_KEY },
        create: { key: AUTO_APPROVE_KEY, value: input, updatedById: actor.id! },
        update: { value: input, updatedById: actor.id! },
      });
      await this.audit.record({ actor, action: 'risk.auto_approve.updated', entityType: 'PlatformSetting', entityId: AUTO_APPROVE_KEY, before, after: input, meta }, tx);
    });
    return input;
  }
}

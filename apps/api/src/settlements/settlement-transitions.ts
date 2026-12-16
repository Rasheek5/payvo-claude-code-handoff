import { Injectable } from '@nestjs/common';
import type { SettlementStatus } from '@payvo/db';
import { AuditService, type Actor } from '../audit/audit.service.js';
import type { RequestMeta } from '../common/request-meta.js';
import type { Db } from '../prisma/prisma.service.js';
import { OutboxService } from '../webhooks/outbox.service.js';
import { SETTLEMENT_INCLUDE, merchantSettlementView } from './settlement-views.js';

interface Who {
  actor: Actor;
  meta?: RequestMeta;
}

/**
 * The two final moves of a settlement, shared by Finance's manual actions and payout providers,
 * so both record the same audit entries and the merchant gets the same settlement.paid event.
 * Each move is conditional on the current status (`from`), so concurrent updates apply once.
 */
@Injectable()
export class SettlementTransitions {
  constructor(
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  /** False if the settlement wasn't in one of `from`. */
  async paid(tx: Db, id: string, from: SettlementStatus[], paid: { paidAt: Date; reference: string; paidById: string | null }, who: Who): Promise<boolean> {
    const { count } = await tx.settlement.updateMany({
      where: { id, status: { in: from } },
      data: { status: 'paid', paidAt: paid.paidAt, paidReference: paid.reference, paidById: paid.paidById },
    });
    if (count === 0) return false;
    const row = await tx.settlement.findUniqueOrThrow({ where: { id }, include: SETTLEMENT_INCLUDE });
    await this.audit.record({ ...who, merchantId: row.merchantId, action: 'settlement.paid', entityType: 'Settlement', entityId: id, after: { status: 'paid', reference: paid.reference, paidAt: paid.paidAt.toISOString() } }, tx);
    await this.outbox.emit(tx, { merchantId: row.merchantId, mode: row.mode, type: 'settlement.paid', data: merchantSettlementView(row) });
    return true;
  }

  /** The payout stays owed: Finance can send it again or mark it paid. False if it wasn't in one of `from`. */
  async failed(tx: Db, id: string, from: SettlementStatus[], failure: { failedAt: Date; reason: string }, who: Who): Promise<boolean> {
    const { count } = await tx.settlement.updateMany({ where: { id, status: { in: from } }, data: { status: 'failed', failedAt: failure.failedAt, failureReason: failure.reason } });
    if (count === 0) return false;
    const { merchantId } = await tx.settlement.findUniqueOrThrow({ where: { id }, select: { merchantId: true } });
    await this.audit.record({ ...who, merchantId, action: 'settlement.failed', entityType: 'Settlement', entityId: id, after: { reason: failure.reason } }, tx);
    return true;
  }
}

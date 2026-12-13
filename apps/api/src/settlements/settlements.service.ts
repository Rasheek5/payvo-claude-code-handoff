import { Injectable } from '@nestjs/common';
import type { Prisma } from '@payvo/db';
import type {
  BankAccount,
  MarkSettlementPaid,
  SettlementBankDetails,
  SettlementDetail,
  SettlementList,
  SettlementListQuery,
  SettlementView,
} from '@payvo/schemas';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { addDays, startOfUtcDay, utcDay } from '../common/dates.js';
import { apiError, notFound } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SecretBox } from '../secrets/secret-box.service.js';
import { OutboxService } from '../webhooks/outbox.service.js';
import { SettlementJobs } from './settlement-jobs.js';
import { SETTLEMENT_INCLUDE, bankContext, toSettlementView, type SettlementRow } from './settlement-views.js';

const LIST_LIMIT = 200;
const DETAIL_LINES = 500;

/**
 * Admin → Settlements. Finance sends the bank transfer outside Payvo, then marks the settlement
 * paid (or failed, e.g. the bank returned it; a failed one can be marked paid after a retry).
 */
@Injectable()
export class SettlementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: SettlementJobs,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly box: SecretBox,
    private readonly clock: Clock,
  ) {}

  async list(q: SettlementListQuery): Promise<SettlementList> {
    const where: Prisma.SettlementWhereInput = { mode: q.mode, ...(q.merchantId ? { merchantId: q.merchantId } : {}) };
    const [rows, pending, paid30dCount, failedCount] = await Promise.all([
      this.prisma.settlement.findMany({
        where: { ...where, ...(q.status ? { status: q.status } : {}) },
        include: SETTLEMENT_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: LIST_LIMIT,
      }),
      this.prisma.settlement.groupBy({ by: ['currency'], where: { ...where, status: 'pending' }, _sum: { net: true }, _count: { _all: true } }),
      this.prisma.settlement.count({ where: { ...where, status: 'paid', paidAt: { gte: addDays(this.clock.now(), -30) } } }),
      this.prisma.settlement.count({ where: { ...where, status: 'failed' } }),
    ]);
    return {
      stats: {
        pendingCount: pending.reduce((n, g) => n + g._count._all, 0),
        pending: pending.map((g) => ({ currency: g.currency as SettlementView['currency'], net: Number(g._sum.net ?? 0n) })),
        paid30dCount,
        failedCount,
      },
      data: rows.map(toSettlementView),
    };
  }

  async get(id: string): Promise<SettlementDetail> {
    const s = await this.find(id);
    const [payments, refunds] = await Promise.all([
      this.prisma.payment.findMany({ where: { settlementId: id }, orderBy: { succeededAt: 'asc' }, take: DETAIL_LINES }),
      this.prisma.refund.findMany({ where: { settlementId: id }, include: { payment: { select: { reference: true } } }, orderBy: { succeededAt: 'asc' }, take: DETAIL_LINES }),
    ]);
    return {
      ...toSettlementView(s),
      lines: [
        ...payments.map((p) => ({ type: 'payment' as const, id: p.id, paymentId: p.id, reference: p.reference, amount: Number(p.amount), fee: Number(p.vendorFee ?? 0n), date: p.succeededAt!.toISOString() })),
        ...refunds.map((r) => ({ type: 'refund' as const, id: r.id, paymentId: r.paymentId, reference: r.payment.reference, amount: -Number(r.amount), fee: 0, date: r.succeededAt!.toISOString() })),
      ],
    };
  }

  /** Full account details for the transfer. Every view is audited. */
  async bankDetails(id: string, actor: Actor, meta: RequestMeta): Promise<SettlementBankDetails> {
    const s = await this.find(id);
    if (!s.bankSealed) throw apiError(409, 'INVALID_STATE', 'This merchant had no bank account on file when the settlement was made');
    const a = JSON.parse(this.box.open(s.bankSealed, bankContext(id))) as BankAccount;
    await this.audit.record({ actor, action: 'settlement.bank_details_viewed', entityType: 'Settlement', entityId: id, meta });
    return { bankName: a.bankName, holderName: a.holderName, accountNumber: a.accountNumber, swift: a.swift, branchCode: a.branchCode ?? null, iban: a.iban ?? null, currency: a.currency };
  }

  async markPaid(id: string, body: MarkSettlementPaid, actor: Actor, meta: RequestMeta): Promise<SettlementView> {
    const s = await this.find(id);
    const paidAt = utcDay(body.paidOn);
    if (paidAt < startOfUtcDay(s.createdAt) || paidAt > this.clock.now()) {
      throw apiError(400, 'VALIDATION_FAILED', 'The transfer date must be between the settlement date and today', { issues: [{ path: 'paidOn', message: 'Between the settlement date and today' }] });
    }
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.settlement.updateMany({
        where: { id, status: { in: ['pending', 'failed'] } },
        data: { status: 'paid', paidAt, paidReference: body.reference, paidById: actor.id ?? null },
      });
      if (count === 0) throw apiError(409, 'INVALID_STATE', 'This settlement is already paid');
      const row = await tx.settlement.findUniqueOrThrow({ where: { id }, include: SETTLEMENT_INCLUDE });
      await this.audit.record({ actor, action: 'settlement.paid', entityType: 'Settlement', entityId: id, before: { status: s.status }, after: { status: 'paid', reference: body.reference, paidOn: body.paidOn }, meta }, tx);
      await this.outbox.emit(tx, { merchantId: row.merchantId, mode: row.mode, type: 'settlement.paid', data: merchantView(row) });
    });
    await this.jobs.sendPaidEmails();
    return toSettlementView(await this.find(id));
  }

  async markFailed(id: string, reason: string, actor: Actor, meta: RequestMeta): Promise<SettlementView> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.settlement.updateMany({ where: { id, status: 'pending' }, data: { status: 'failed', failedAt: this.clock.now(), failureReason: reason } });
      if (count === 0) {
        await this.find(id);
        throw apiError(409, 'INVALID_STATE', 'Only pending settlements can be marked failed');
      }
      await this.audit.record({ actor, action: 'settlement.failed', entityType: 'Settlement', entityId: id, after: { reason }, meta }, tx);
    });
    return toSettlementView(await this.find(id));
  }

  private async find(id: string): Promise<SettlementRow> {
    const s = await this.prisma.settlement.findUnique({ where: { id }, include: SETTLEMENT_INCLUDE });
    if (!s) throw notFound('Settlement');
    return s;
  }
}

/** The settlement.paid webhook payload: the merchant's own figures, no bank or staff details. */
function merchantView(s: SettlementRow) {
  const v = toSettlementView(s);
  return {
    id: v.id,
    object: 'settlement',
    mode: v.mode,
    currency: v.currency,
    status: v.status,
    cutoffDate: v.cutoffDate,
    gross: v.gross,
    refunds: v.refunds,
    fees: v.fees,
    net: v.net,
    paymentCount: v.paymentCount,
    refundCount: v.refundCount,
    paidAt: v.paidAt,
    paidReference: v.paidReference,
  };
}

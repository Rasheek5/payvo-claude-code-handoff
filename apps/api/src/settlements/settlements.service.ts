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
import { SettlementJobs } from './settlement-jobs.js';
import { SettlementTransitions } from './settlement-transitions.js';
import { SETTLEMENT_INCLUDE, bankContext, toSettlementView, type SettlementRow } from './settlement-views.js';

const LIST_LIMIT = 200;
const DETAIL_LINES = 500;

/**
 * Admin → Settlements. Finance sends a settlement through a payout provider (SettlementPayouts),
 * or transfers it outside Payvo and marks it paid (or failed, e.g. the bank returned it; a failed
 * one can be sent or marked paid again).
 */
@Injectable()
export class SettlementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: SettlementJobs,
    private readonly transitions: SettlementTransitions,
    private readonly audit: AuditService,
    private readonly box: SecretBox,
    private readonly clock: Clock,
  ) {}

  async list(q: SettlementListQuery): Promise<SettlementList> {
    const where: Prisma.SettlementWhereInput = { mode: q.mode, ...(q.merchantId ? { merchantId: q.merchantId } : {}) };
    const [rows, pending, processingCount, paid30dCount, failedCount] = await Promise.all([
      this.prisma.settlement.findMany({
        where: { ...where, ...(q.status ? { status: q.status } : {}) },
        include: SETTLEMENT_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: LIST_LIMIT,
      }),
      this.prisma.settlement.groupBy({ by: ['currency'], where: { ...where, status: 'pending' }, _sum: { net: true }, _count: { _all: true } }),
      this.prisma.settlement.count({ where: { ...where, status: 'processing' } }),
      this.prisma.settlement.count({ where: { ...where, status: 'paid', paidAt: { gte: addDays(this.clock.now(), -30) } } }),
      this.prisma.settlement.count({ where: { ...where, status: 'failed' } }),
    ]);
    return {
      stats: {
        pendingCount: pending.reduce((n, g) => n + g._count._all, 0),
        pending: pending.map((g) => ({ currency: g.currency as SettlementView['currency'], net: Number(g._sum.net ?? 0n) })),
        processingCount,
        paid30dCount,
        failedCount,
      },
      data: rows.map(toSettlementView),
    };
  }

  /** One settlement with its lines; with `merchantId`, only that merchant's (merchant panel). */
  async get(id: string, merchantId?: string): Promise<SettlementDetail> {
    const s = await this.find(id, merchantId);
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
      // A settlement sent through a provider is settled by the provider, not by hand.
      const done = await this.transitions.paid(tx, id, ['pending', 'failed'], { paidAt, reference: body.reference, paidById: actor.id ?? null }, { actor, meta });
      if (!done) throw apiError(409, 'INVALID_STATE', s.status === 'processing' ? 'This settlement was sent through a payout provider; wait for it to confirm' : 'This settlement is already paid');
    });
    await this.jobs.sendPaidEmails();
    return toSettlementView(await this.find(id));
  }

  async markFailed(id: string, reason: string, actor: Actor, meta: RequestMeta): Promise<SettlementView> {
    await this.find(id);
    await this.prisma.$transaction(async (tx) => {
      const done = await this.transitions.failed(tx, id, ['pending'], { failedAt: this.clock.now(), reason }, { actor, meta });
      if (!done) throw apiError(409, 'INVALID_STATE', 'Only pending settlements can be marked failed');
    });
    return toSettlementView(await this.find(id));
  }

  private async find(id: string, merchantId?: string): Promise<SettlementRow> {
    const s = await this.prisma.settlement.findFirst({ where: { id, ...(merchantId ? { merchantId } : {}) }, include: SETTLEMENT_INCLUDE });
    if (!s) throw notFound('Settlement');
    return s;
  }
}

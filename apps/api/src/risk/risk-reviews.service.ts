import { Injectable } from '@nestjs/common';
import type { Prisma } from '@payvo/db';
import { HIGH_RISK_SCORE, type AdminPaymentView, type RiskDecision, type RiskQueue, type RiskQueueFilter } from '@payvo/schemas';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { startOfUtcDay } from '../common/dates.js';
import { apiError, notFound } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PaymentTransitions } from '../payments/payment-transitions.js';
import { ADMIN_INCLUDE, toAdminPaymentView } from '../payments/payment-views.js';
import { PaymentsService } from '../payments/payments.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

const QUEUE_LIMIT = 100;

const FILTERS: Record<RiskQueueFilter, Prisma.PaymentWhereInput> = {
  pending: { reviewStatus: 'pending' },
  high_risk: { reviewStatus: 'pending', riskScore: { gte: HIGH_RISK_SCORE } },
  approved: { reviewStatus: 'approved' },
  declined: { reviewStatus: 'declined' },
};

/**
 * Confirmations → Payments: payments a `review` rule held before they reached a vendor
 * (owner decision 2026-12-13). Approving sends the payment on as if it were new; declining
 * fails it. Either way the decision, its author and note stay on the payment and in the audit log.
 */
@Injectable()
export class RiskReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly transitions: PaymentTransitions,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /** The whole queue for staff; with `merchantId`, that merchant's held payments only. */
  async queue(filter: RiskQueueFilter, merchantId?: string): Promise<RiskQueue> {
    const today = startOfUtcDay(this.clock.now());
    const own = merchantId ? { merchantId } : {};
    const [rows, pending, highRisk, approvedToday, declinedToday] = await Promise.all([
      this.prisma.payment.findMany({
        where: { ...FILTERS[filter], ...own },
        include: ADMIN_INCLUDE,
        // Oldest held first: they have waited longest. Decided ones newest first.
        orderBy: filter === 'pending' || filter === 'high_risk' ? [{ createdAt: 'asc' }] : [{ reviewedAt: 'desc' }],
        take: QUEUE_LIMIT,
      }),
      this.prisma.payment.count({ where: { ...FILTERS.pending, ...own } }),
      this.prisma.payment.count({ where: { ...FILTERS.high_risk, ...own } }),
      this.prisma.payment.count({ where: { reviewStatus: 'approved', reviewedAt: { gte: today }, ...own } }),
      this.prisma.payment.count({ where: { reviewStatus: 'declined', reviewedAt: { gte: today }, ...own } }),
    ]);
    const views = rows.map(toAdminPaymentView);
    return { stats: { pending, highRisk, approvedToday, declinedToday }, data: merchantId ? await this.asMerchantSees(merchantId, rows, views) : views };
  }

  /**
   * What a merchant sees: Payvo's rules as "Payvo risk check" (their conditions stay private), and
   * staff decisions as "Payvo support", without the staff member's name or internal note.
   */
  private async asMerchantSees(merchantId: string, rows: { reviewedById: string | null }[], views: AdminPaymentView[]): Promise<AdminPaymentView[]> {
    const [users, rules] = await Promise.all([
      this.prisma.merchantUser.findMany({ where: { merchantId }, select: { id: true } }),
      this.prisma.riskRule.findMany({ where: { merchantId }, select: { id: true } }),
    ]);
    const team = new Set(users.map((u) => u.id));
    const ownRules = new Set(rules.map((r) => r.id));
    return views.map((v, i) => {
      if (!v.risk) return v;
      const review = v.risk.review;
      const byStaff = review?.by && !team.has(rows[i]!.reviewedById ?? '');
      return {
        ...v,
        risk: {
          ...v.risk,
          rules: v.risk.rules.map((r) => (ownRules.has(r.id) ? r : { id: 'payvo', name: 'Payvo risk check' })),
          review: review && byStaff ? { ...review, by: 'Payvo support', note: null } : review,
        },
      };
    });
  }

  /**
   * With `merchantId`, the merchant's own team is deciding: it may decline any of its held
   * payments, but approve only those its own rules alone held. Payvo's holds are Payvo's to approve.
   */
  async decide(paymentId: string, body: RiskDecision, actor: Actor, reviewerName: string, meta: RequestMeta, merchantId?: string) {
    const own = merchantId ? { merchantId } : {};
    if (merchantId && body.decision === 'approve') {
      const held = await this.prisma.payment.findFirst({ where: { id: paymentId, ...own }, select: { reviewByMerchant: true } });
      if (held && !held.reviewByMerchant) throw apiError(403, 'FORBIDDEN', 'Payvo approves payments held by its risk checks. You can decline them.');
    }
    const now = this.clock.now();
    const review = { reviewedById: actor.id ?? null, reviewedByName: reviewerName, reviewedAt: now, reviewNote: body.note ?? null };
    const payment = await this.prisma.$transaction(async (tx) => {
      // Claim the decision: only one reviewer can move a held payment.
      const { count } = await tx.payment.updateMany({
        where: { id: paymentId, status: 'in_review', reviewStatus: 'pending', ...own },
        data: { ...review, reviewStatus: body.decision === 'approve' ? 'approved' : 'declined' },
      });
      if (count === 0) {
        if (!(await tx.payment.findFirst({ where: { id: paymentId, ...own }, select: { id: true } }))) throw notFound('Payment');
        throw apiError(409, 'INVALID_STATE', 'This payment was already reviewed');
      }
      const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
      if (body.decision === 'decline') {
        await this.transitions.apply(tx, p, 'failed', { failureCode: 'risk_declined', failureMessage: 'This payment was declined after review.' });
      }
      await this.audit.record(
        { actor, merchantId: p.merchantId, action: `payment.review_${body.decision === 'approve' ? 'approved' : 'declined'}`, entityType: 'Payment', entityId: paymentId, after: { note: body.note ?? null, riskScore: p.riskScore }, meta },
        tx,
      );
      return p;
    });
    // Approved: route and send it now, outside the transaction (vendor calls).
    if (body.decision === 'approve') await this.payments.dispatch(payment);
    return this.payments.adminGet(paymentId);
  }
}

import { Injectable } from '@nestjs/common';
import type { Prisma, PaymentStatus, RefundStatus, MandateStatus } from '@payvo/db';
import {
  MANDATE_COUNTRY,
  PAYMENT_METHOD_INFO,
  type Country,
  type Currency,
  type LiveEvent,
  type LiveFeed,
  type LiveQuery,
  type LiveTone,
  type MandateMethod,
  type PaymentMethod,
  type VendorAdapterId,
} from '@payvo/schemas';
import { addDays, startOfUtcDay } from '../common/dates.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Metrics, paymentsIn, type Scope } from './metrics.js';

const PAYMENT_TEXT: Record<PaymentStatus, { verb: string; tone: LiveTone; label: string }> = {
  created: { verb: 'payment created', tone: 'pending', label: 'Pending' },
  in_review: { verb: 'payment held for review', tone: 'pending', label: 'Review' },
  pending: { verb: 'payment awaiting the customer', tone: 'pending', label: 'Pending' },
  processing: { verb: 'payment processing', tone: 'pending', label: 'Pending' },
  succeeded: { verb: 'payment succeeded', tone: 'success', label: 'Success' },
  failed: { verb: 'payment failed', tone: 'failed', label: 'Failed' },
  canceled: { verb: 'payment canceled', tone: 'failed', label: 'Canceled' },
};
const REFUND_TEXT: Record<RefundStatus, { verb: string; tone: LiveTone }> = {
  pending: { verb: 'refund pending', tone: 'pending' },
  succeeded: { verb: 'refund completed', tone: 'success' },
  failed: { verb: 'refund failed', tone: 'failed' },
};
const MANDATE_TEXT: Record<MandateStatus, { verb: string; tone: LiveTone }> = {
  pending: { verb: 'recurring mandate created', tone: 'info' },
  active: { verb: 'recurring mandate authorised', tone: 'info' },
  failed: { verb: 'recurring mandate failed', tone: 'failed' },
  canceled: { verb: 'recurring mandate canceled', tone: 'failed' },
  expired: { verb: 'recurring mandate expired', tone: 'failed' },
};
const FREQUENCY_SUFFIX: Record<string, string> = { weekly: '/wk', monthly: '/mo', yearly: '/yr' };

type Filter = LiveQuery['filter'];
const PAYMENT_STATUS_FOR: Record<Exclude<Filter, 'all' | 'recurring'>, PaymentStatus[]> = {
  succeeded: ['succeeded'],
  pending: ['created', 'in_review', 'pending', 'processing'],
  failed: ['failed', 'canceled'],
};
const REFUND_STATUS_FOR: Record<Exclude<Filter, 'all' | 'recurring'>, RefundStatus[]> = { succeeded: ['succeeded'], pending: ['pending'], failed: ['failed'] };
const MANDATE_STATUS_FOR: Record<Exclude<Filter, 'all' | 'recurring'>, MandateStatus[]> = {
  succeeded: ['active'],
  pending: ['pending'],
  failed: ['failed', 'canceled', 'expired'],
};

const MERCHANT = { select: { id: true, legalName: true, isPlatform: true } } as const;
const VENDOR = { select: { adapter: true } } as const;

/**
 * Live Activity feed (payvo-admin-v3 #panel-live): the latest change of each payment, refund
 * and mandate, newest first. The page polls with `after` and pages back with `before`.
 */
@Injectable()
export class LiveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly metrics: Metrics,
  ) {}

  /** Every merchant's events, or one merchant's when `merchantId` is given (merchant panel). */
  async feed(q: LiveQuery, merchantId?: string): Promise<LiveFeed> {
    const scope: Scope = { mode: q.mode, merchantId };
    const [stats, events] = await Promise.all([this.stats(scope), this.events(q, scope)]);
    const more = events.length > q.limit;
    const page = events.slice(0, q.limit);
    return { stats, events: page, nextBefore: more ? page.at(-1)!.at : null };
  }

  private async stats(scope: Scope): Promise<LiveFeed['stats']> {
    const now = this.metrics.now();
    const today = startOfUtcDay(now);
    const created = (from: Date, to: Date): Prisma.PaymentWhereInput => ({ ...paymentsIn(scope), createdAt: { gte: from, lt: to } });
    const [todayCount, yesterday, succeeded, failed, processingNow] = await Promise.all([
      this.prisma.payment.count({ where: created(today, now) }),
      this.prisma.payment.count({ where: created(addDays(today, -1), today) }),
      this.prisma.payment.count({ where: { ...created(today, now), status: 'succeeded' } }),
      this.prisma.payment.count({ where: { ...created(today, now), status: { in: ['failed', 'canceled'] } } }),
      this.prisma.payment.count({ where: { ...paymentsIn(scope), status: { in: ['in_review', 'pending', 'processing'] }, createdAt: { gte: new Date(now.getTime() - 3_600_000) } } }),
    ]);
    return { eventsToday: { value: todayCount, previous: yesterday }, succeeded, failed, processingNow };
  }

  private async events(q: LiveQuery, scope: Scope): Promise<LiveEvent[]> {
    const take = q.limit + 1;
    const at = { ...(q.before ? { lt: new Date(q.before) } : {}), ...(q.after ? { gt: new Date(q.after) } : {}) };
    const status = q.filter === 'all' || q.filter === 'recurring' ? null : q.filter;
    const country = q.country;
    const mandateMethods = country ? (Object.entries(MANDATE_COUNTRY) as [MandateMethod, Country][]).filter(([, c]) => c === country).map(([m]) => m) : null;

    const paymentWhere: Prisma.PaymentWhereInput = {
      ...paymentsIn(scope),
      updatedAt: at,
      ...(status ? { status: { in: PAYMENT_STATUS_FOR[status] } } : {}),
      ...(q.filter === 'recurring' ? { mandateId: { not: null } } : {}),
      ...(country ? { country } : {}),
    };
    const [payments, refunds, mandates] = await Promise.all([
      this.prisma.payment.findMany({ where: paymentWhere, include: { merchant: MERCHANT, vendor: VENDOR }, orderBy: { updatedAt: 'desc' }, take }),
      q.filter === 'recurring'
        ? []
        : this.prisma.refund.findMany({
            where: {
              mode: q.mode,
              updatedAt: at,
              ...(scope.merchantId ? { merchantId: scope.merchantId } : { merchant: { isPlatform: false } }),
              ...(status ? { status: { in: REFUND_STATUS_FOR[status] } } : {}),
              ...(country ? { payment: { country } } : {}),
            },
            include: { merchant: MERCHANT, vendor: VENDOR, payment: { select: { method: true, country: true, customerEmail: true } } },
            orderBy: { updatedAt: 'desc' },
            take,
          }),
      mandateMethods?.length === 0
        ? []
        : this.prisma.mandate.findMany({
            where: {
              mode: q.mode,
              updatedAt: at,
              ...(scope.merchantId ? { merchantId: scope.merchantId } : {}),
              ...(status ? { status: { in: MANDATE_STATUS_FOR[status] } } : {}),
              ...(mandateMethods ? { method: { in: mandateMethods } } : {}),
            },
            include: { merchant: MERCHANT, vendor: VENDOR },
            orderBy: { updatedAt: 'desc' },
            take,
          }),
    ]);

    const events: LiveEvent[] = [
      ...payments.map((p): LiveEvent => {
        const t = PAYMENT_TEXT[p.status];
        return {
          key: `${p.id}:${p.status}`,
          kind: 'payment',
          objectId: p.id,
          merchant: { id: p.merchant.id, legalName: p.merchant.legalName },
          title: `${PAYMENT_METHOD_INFO[p.method as PaymentMethod].label} ${t.verb}`,
          customerEmail: p.customerEmail,
          processor: (p.vendor?.adapter as VendorAdapterId | undefined) ?? null,
          tone: t.tone,
          label: p.mandateId && t.tone === 'success' ? 'Recurring' : t.label,
          method: p.method as PaymentMethod,
          country: p.country as Country,
          amount: Number(p.amount),
          currency: p.currency as Currency,
          amountSuffix: '',
          at: p.updatedAt.toISOString(),
        };
      }),
      ...refunds.map((r): LiveEvent => {
        const t = REFUND_TEXT[r.status];
        return {
          key: `${r.id}:${r.status}`,
          kind: 'refund',
          objectId: r.id,
          merchant: { id: r.merchant.id, legalName: r.merchant.legalName },
          title: `${PAYMENT_METHOD_INFO[r.payment.method as PaymentMethod].label} ${t.verb}`,
          customerEmail: r.payment.customerEmail,
          processor: (r.vendor?.adapter as VendorAdapterId | undefined) ?? null,
          tone: t.tone,
          label: 'Refund',
          method: r.payment.method as PaymentMethod,
          country: r.payment.country as Country,
          amount: Number(r.amount),
          currency: r.currency as Currency,
          amountSuffix: '',
          at: r.updatedAt.toISOString(),
        };
      }),
      ...mandates.map((m): LiveEvent => {
        const t = MANDATE_TEXT[m.status];
        const method = m.method as MandateMethod;
        return {
          key: `${m.id}:${m.status}`,
          kind: 'mandate',
          objectId: m.id,
          merchant: { id: m.merchant.id, legalName: m.merchant.legalName },
          title: `${PAYMENT_METHOD_INFO[method].label} ${t.verb}`,
          customerEmail: m.customerEmail,
          processor: (m.vendor?.adapter as VendorAdapterId | undefined) ?? null,
          tone: t.tone,
          label: 'Mandate',
          method,
          country: MANDATE_COUNTRY[method],
          amount: Number(m.maxAmount),
          currency: m.currency as Currency,
          amountSuffix: FREQUENCY_SUFFIX[m.frequency] ?? '',
          at: m.updatedAt.toISOString(),
        };
      }),
    ];
    return events.sort((a, b) => b.at.localeCompare(a.at) || b.key.localeCompare(a.key)).slice(0, take);
  }
}

import { Injectable } from '@nestjs/common';
import type { PaymentMode } from '@payvo/db';
import {
  PAYMENT_METHODS,
  type AnalyticsQuery,
  type AnalyticsView,
  type Country,
  type Currency,
  type DailyVolume,
  type DashboardView,
  type MerchantDashboardView,
  type InsightsQuery,
  type PaymentMethod,
  type RevenueQuery,
  type RevenueView,
} from '@payvo/schemas';
import { addDays, startOfUtcDay, startOfUtcMonth } from '../common/dates.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { changePct, Metrics, paymentsIn, type Period, type Scope } from './metrics.js';

const TOP_MERCHANTS = 5;
const REVENUE_DAYS = 30;
const SERIES = { hourly: { unit: 'hour', buckets: 24 }, daily: { unit: 'day', buckets: 14 }, weekly: { unit: 'week', buckets: 12 } } as const;

/** Month-to-date and the same stretch of the previous month (e.g. 1–13 Dec vs 1–13 Nov). */
function monthToDate(now: Date): { current: Period; previous: Period } {
  const start = startOfUtcMonth(now);
  const prevStart = startOfUtcMonth(now, -1);
  const elapsed = now.getTime() - start.getTime();
  return { current: { from: start, to: now }, previous: { from: prevStart, to: new Date(Math.min(prevStart.getTime() + elapsed, start.getTime())) } };
}

const monthLabel = (d: Date) => d.toISOString().slice(0, 7);

/** Dashboard, Analytics and Live Activity → Revenue & Costs (payvo-admin-v3 panels, docs/03 item 5). */
@Injectable()
export class InsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly metrics: Metrics,
  ) {}

  async dashboard(q: InsightsQuery): Promise<DashboardView> {
    const scope: Scope = { mode: q.mode };
    const now = this.metrics.now();
    const currencies = await this.metrics.currencies(scope);
    const currency = this.metrics.pick(q.currency, currencies);
    const today = startOfUtcDay(now);
    const day = (offset: number): Period => ({ from: addDays(today, offset), to: addDays(today, offset + 1) });
    const { current: mtd, previous: prevMtd } = monthToDate(now);
    const monthStart = startOfUtcMonth(now);
    const hourAgo = new Date(now.getTime() - 3_600_000);

    const [merchants, newThisMonth, newLastMonth, volumeToday, volumeYesterday, heldPayments, applications, newHeld, newApplications, mrr] = await Promise.all([
      this.prisma.merchant.count({ where: { status: 'APPROVED', isPlatform: false } }),
      this.prisma.merchantReview.count({ where: { decision: 'APPROVED', createdAt: { gte: monthStart } } }),
      this.prisma.merchantReview.count({ where: { decision: 'APPROVED', createdAt: { gte: startOfUtcMonth(now, -1), lt: monthStart } } }),
      this.metrics.volume(scope, currency, day(0)),
      this.metrics.volume(scope, currency, day(-1)),
      this.prisma.payment.count({ where: { reviewStatus: 'pending' } }),
      this.prisma.merchant.count({ where: { status: 'PENDING_REVIEW', isPlatform: false } }),
      this.prisma.payment.count({ where: { reviewStatus: 'pending', createdAt: { gte: hourAgo } } }),
      this.prisma.merchantOnboarding.count({ where: { submittedAt: { gte: hourAgo }, merchant: { status: 'PENDING_REVIEW' } } }),
      this.metrics.mrr(currency),
    ]);
    const volume7d = await this.last7Days(scope, currency, today);
    const [successRate, successRatePrev, txMtd, txPrev, churn, churnPrev, avg, avgPrev, renewals, vendorHealth, topMerchants, byCountry] = await Promise.all([
      this.metrics.successRate(scope, mtd),
      this.metrics.successRate(scope, prevMtd),
      this.metrics.succeededCount(scope, mtd),
      this.metrics.succeededCount(scope, prevMtd),
      this.prisma.subscription.count({ where: { canceledAt: { gte: mtd.from, lt: mtd.to } } }),
      this.prisma.subscription.count({ where: { canceledAt: { gte: prevMtd.from, lt: prevMtd.to } } }),
      this.metrics.average(scope, currency, mtd),
      this.metrics.average(scope, currency, prevMtd),
      this.prisma.subscription.count({ where: { status: 'active', nextBillingAt: { gte: now, lt: addDays(now, 7) } } }),
      this.metrics.vendorHealth(),
      this.topMerchants(q.mode, mtd, prevMtd),
      this.metrics.byCountry(scope, mtd, prevMtd),
    ]);

    return {
      mode: q.mode,
      currency,
      currencies,
      merchants: { total: merchants, newThisMonth, newLastMonth },
      volumeToday: { value: volumeToday.amount, previous: volumeYesterday.amount },
      pendingConfirmations: { payments: heldPayments, applications, newLastHour: newHeld + newApplications },
      mrr,
      volume7d,
      quick: {
        successRate: { value: successRate, previous: successRatePrev },
        transactionsMtd: { value: txMtd, previous: txPrev },
        churnMtd: { value: churn, previous: churnPrev },
        avgTransaction: { value: avg, previous: avgPrev },
        renewalsThisWeek: renewals,
      },
      vendorHealth,
      topMerchants,
      byCountry,
    };
  }

  /** Merchant panel → Dashboard: the merchant's own payments, held payments, refunds and payouts. */
  async merchantDashboard(q: InsightsQuery, merchantId: string): Promise<MerchantDashboardView> {
    const scope: Scope = { mode: q.mode, merchantId };
    const own = { merchantId, mode: q.mode };
    const now = this.metrics.now();
    const currencies = await this.metrics.currencies(scope);
    const currency = this.metrics.pick(q.currency, currencies);
    const today = startOfUtcDay(now);
    const { current: mtd, previous: prevMtd } = monthToDate(now);

    const [volumeToday, volumeYesterday, volume7d, successRate, successRatePrev, txMtd, txPrev, avg, avgPrev, byCountry] = await Promise.all([
      this.metrics.volume(scope, currency, { from: today, to: addDays(today, 1) }),
      this.metrics.volume(scope, currency, { from: addDays(today, -1), to: today }),
      this.last7Days(scope, currency, today),
      this.metrics.successRate(scope, mtd),
      this.metrics.successRate(scope, prevMtd),
      this.metrics.succeededCount(scope, mtd),
      this.metrics.succeededCount(scope, prevMtd),
      this.metrics.average(scope, currency, mtd),
      this.metrics.average(scope, currency, prevMtd),
      this.metrics.byCountry(scope, mtd, prevMtd),
    ]);
    const [heldForReview, pendingRefunds, activeMandates, owed, lastPaid] = await Promise.all([
      this.prisma.payment.count({ where: { ...own, reviewStatus: 'pending' } }),
      this.prisma.refund.count({ where: { ...own, status: 'pending' } }),
      this.prisma.mandate.count({ where: { ...own, status: 'active' } }),
      this.prisma.settlement.groupBy({ by: ['currency'], where: { ...own, status: { in: ['pending', 'processing', 'failed'] } }, _sum: { net: true }, _count: { _all: true } }),
      this.prisma.settlement.findFirst({ where: { ...own, status: 'paid' }, orderBy: { paidAt: 'desc' }, select: { id: true, currency: true, net: true, paidAt: true } }),
    ]);

    return {
      mode: q.mode,
      currency,
      currencies,
      volumeToday: { value: volumeToday.amount, previous: volumeYesterday.amount },
      volume7d,
      quick: {
        successRate: { value: successRate, previous: successRatePrev },
        transactionsMtd: { value: txMtd, previous: txPrev },
        avgTransaction: { value: avg, previous: avgPrev },
      },
      heldForReview,
      pendingRefunds,
      activeMandates,
      payoutsOwed: owed
        .map((o) => ({ currency: o.currency as Currency, net: Number(o._sum.net ?? 0n), count: o._count._all }))
        .sort((a, b) => b.count - a.count),
      lastPayout: lastPaid?.paidAt ? { id: lastPaid.id, currency: lastPaid.currency as Currency, net: Number(lastPaid.net), paidAt: lastPaid.paidAt.toISOString() } : null,
      byCountry,
    };
  }

  /** Succeeded volume for each of the last 7 UTC days, today last. */
  private last7Days(scope: Scope, currency: Currency, today: Date): Promise<DailyVolume[]> {
    return Promise.all(
      Array.from({ length: 7 }, async (_, i) => {
        const from = addDays(today, i - 6);
        const v = await this.metrics.volume(scope, currency, { from, to: addDays(from, 1) });
        return { date: from.toISOString().slice(0, 10), ...v };
      }),
    );
  }

  /** All merchants, or one merchant's own figures when `merchantId` is given (merchant panel). */
  async analytics(q: AnalyticsQuery, merchantId?: string): Promise<AnalyticsView> {
    const scope: Scope = { mode: q.mode, merchantId };
    const now = this.metrics.now();
    const months = Array.from({ length: 12 }, (_, i) => monthLabel(startOfUtcMonth(now, -i)));
    const month = q.month && months.includes(q.month) ? q.month : months[0]!;
    const from = new Date(`${month}-01T00:00:00.000Z`);
    const isCurrent = month === months[0];
    // The current month is compared with the same days of last month; a past month with all of the one before.
    const { current, previous } = isCurrent
      ? monthToDate(now)
      : { current: { from, to: startOfUtcMonth(from, 1) }, previous: { from: startOfUtcMonth(from, -1), to: from } };
    const currencies = await this.metrics.currencies(scope);
    const currency = this.metrics.pick(q.currency, currencies);

    const [volume, volumePrev, tx, txPrev, avg, avgPrev, rate, ratePrev, byCountry, methods] = await Promise.all([
      this.metrics.volume(scope, currency, current),
      this.metrics.volume(scope, currency, previous),
      this.metrics.succeededCount(scope, current),
      this.metrics.succeededCount(scope, previous),
      this.metrics.average(scope, currency, current),
      this.metrics.average(scope, currency, previous),
      this.metrics.successRate(scope, current),
      this.metrics.successRate(scope, previous),
      this.metrics.byCountry(scope, current, previous),
      this.prisma.payment.groupBy({
        by: ['method'],
        where: { ...paymentsIn(scope), status: 'succeeded', succeededAt: { gte: current.from, lt: current.to } },
        _count: { _all: true },
      }),
    ]);
    const total = methods.reduce((n, m) => n + m._count._all, 0);
    return {
      mode: q.mode,
      month,
      months,
      currency,
      currencies,
      volume: { value: volume.amount, previous: volumePrev.amount },
      transactions: { value: tx, previous: txPrev },
      avgTransaction: { value: avg, previous: avgPrev },
      successRate: { value: rate, previous: ratePrev },
      byCountry,
      byMethod: methods
        .map((m) => ({ method: m.method as PaymentMethod, count: m._count._all, sharePct: total ? Math.round((m._count._all / total) * 1000) / 10 : 0 }))
        .sort((a, b) => b.count - a.count || PAYMENT_METHODS.indexOf(a.method) - PAYMENT_METHODS.indexOf(b.method)),
    };
  }

  /** Live Activity → Revenue & Costs: the last 30 days. Fees are the vendor fees stored on each payment. */
  async revenue(q: RevenueQuery): Promise<RevenueView> {
    const scope: Scope = { mode: q.mode };
    const now = this.metrics.now();
    const since = addDays(now, -REVENUE_DAYS);
    const currencies = await this.metrics.currencies(scope);
    const currency = this.metrics.pick(q.currency, currencies);
    const succeeded = { ...paymentsIn(scope), status: 'succeeded' as const, succeededAt: { gte: since } };
    const { unit, buckets } = SERIES[q.granularity];
    const seriesFrom =
      unit === 'hour'
        ? new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000 - (buckets - 1) * 3_600_000)
        : unit === 'day'
          ? addDays(startOfUtcDay(now), -(buckets - 1))
          : addDays(startOfIsoWeek(now), -7 * (buckets - 1));

    const [byCurrency, refunds, points, vendorHealth, byVendor, invoices, costs] = await Promise.all([
      this.prisma.payment.groupBy({ by: ['currency'], where: succeeded, _sum: { amount: true, vendorFee: true }, _count: { _all: true } }),
      this.prisma.refund.groupBy({ by: ['currency'], where: { mode: q.mode, status: 'succeeded', succeededAt: { gte: since }, merchant: { isPlatform: false } }, _sum: { amount: true } }),
      this.metrics.series(scope, currency, unit, seriesFrom, buckets),
      this.metrics.vendorHealth(),
      this.prisma.payment.groupBy({ by: ['vendorId'], where: { ...succeeded, currency }, _sum: { amount: true, vendorFee: true }, _count: { _all: true } }),
      this.prisma.invoice.aggregate({ where: { status: 'paid', currency, paidAt: { gte: since } }, _sum: { amount: true } }),
      this.prisma.payment.groupBy({ by: ['vendorId', 'method', 'currency'], where: succeeded, _sum: { amount: true, vendorFee: true }, _count: { _all: true } }),
    ]);
    const vendorIds = [...new Set([...byVendor, ...costs].flatMap((r) => (r.vendorId ? [r.vendorId] : [])))];
    const names = new Map((await this.prisma.vendor.findMany({ where: { id: { in: vendorIds } }, select: { id: true, name: true } })).map((v) => [v.id, v.name]));
    const n = (v: bigint | null | undefined) => Number(v ?? 0n);

    return {
      mode: q.mode,
      currency,
      currencies,
      byCurrency: byCurrency
        .map((r) => ({
          currency: r.currency as Currency,
          volume: n(r._sum.amount),
          count: r._count._all,
          vendorFees: n(r._sum.vendorFee),
          refunds: n(refunds.find((x) => x.currency === r.currency)?._sum.amount),
        }))
        .sort((a, b) => b.count - a.count),
      series: { granularity: q.granularity, points },
      vendorHealth,
      byVendor: byVendor
        .filter((r) => r.vendorId)
        .map((r) => ({ vendorId: r.vendorId!, name: names.get(r.vendorId!) ?? 'Unknown vendor', volume: n(r._sum.amount), count: r._count._all, vendorFees: n(r._sum.vendorFee) }))
        .sort((a, b) => b.volume - a.volume),
      subscriptionRevenue: n(invoices._sum.amount),
      vendorCosts: costs
        .filter((r) => r.vendorId)
        .map((r) => {
          const volume = n(r._sum.amount);
          const fees = n(r._sum.vendorFee);
          return {
            vendor: names.get(r.vendorId!) ?? 'Unknown vendor',
            method: r.method as PaymentMethod,
            currency: r.currency as Currency,
            count: r._count._all,
            volume,
            fees,
            effectiveRate: volume ? ((fees / volume) * 100).toFixed(2) : '0.00',
          };
        })
        .sort((a, b) => a.vendor.localeCompare(b.vendor) || a.currency.localeCompare(b.currency) || b.count - a.count),
    };
  }

  /** Busiest merchants by succeeded payments this month, with volume in each one's main currency. */
  private async topMerchants(mode: PaymentMode, p: Period, previous: Period): Promise<DashboardView['topMerchants']> {
    const where = (period: Period) => ({ ...paymentsIn({ mode }), status: 'succeeded' as const, succeededAt: { gte: period.from, lt: period.to } });
    const [rows, before] = await Promise.all([
      this.prisma.payment.groupBy({ by: ['merchantId', 'currency'], where: where(p), _sum: { amount: true }, _count: { _all: true } }),
      this.prisma.payment.groupBy({ by: ['merchantId'], where: where(previous), _count: { _all: true } }),
    ]);
    const perMerchant = new Map<string, { count: number; main: (typeof rows)[number] }>();
    for (const r of rows) {
      const m = perMerchant.get(r.merchantId);
      if (!m) perMerchant.set(r.merchantId, { count: r._count._all, main: r });
      else {
        m.count += r._count._all;
        if (r._count._all > m.main._count._all) m.main = r;
      }
    }
    const top = [...perMerchant.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, TOP_MERCHANTS);
    const merchants = await this.prisma.merchant.findMany({ where: { id: { in: top.map(([id]) => id) } }, select: { id: true, legalName: true, country: true } });
    return top.map(([id, m]) => {
      const merchant = merchants.find((x) => x.id === id)!;
      const prev = before.find((b) => b.merchantId === id)?._count._all ?? 0;
      return {
        id,
        legalName: merchant.legalName,
        country: merchant.country as Country,
        currency: m.main.currency as Currency,
        volume: Number(m.main._sum.amount ?? 0n),
        count: m.count,
        changePct: changePct(m.count, prev),
      };
    });
  }
}

/** Monday 00:00 UTC of the week containing `at` (Postgres date_trunc('week') weeks). */
function startOfIsoWeek(at: Date): Date {
  const day = startOfUtcDay(at);
  return addDays(day, -((day.getUTCDay() + 6) % 7));
}

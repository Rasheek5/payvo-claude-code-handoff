import { Injectable } from '@nestjs/common';
import { Prisma, type PaymentMode } from '@payvo/db';
import {
  COUNTRY_CURRENCY,
  countrySchema,
  monthlyEquivalent,
  type Country,
  type CountryVolume,
  type Currency,
  type VendorHealthRow,
} from '@payvo/schemas';
import { Clock } from '../common/clock.js';
import { addDays } from '../common/dates.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface Period {
  from: Date;
  to: Date;
}

/** Whose payments a figure covers: every merchant (admin panel) or one (merchant panel). */
export interface Scope {
  mode: PaymentMode;
  merchantId?: string;
}

/** Merchant payments in scope. Payvo's own invoice payments are subscription revenue, not volume. */
export const paymentsIn = (s: Scope): Prisma.PaymentWhereInput =>
  s.merchantId ? { mode: s.mode, merchantId: s.merchantId } : { mode: s.mode, merchant: { isPlatform: false } };
const succeededIn = (s: Scope, p: Period): Prisma.PaymentWhereInput => ({ ...paymentsIn(s), status: 'succeeded', succeededAt: { gte: p.from, lt: p.to } });

/** Health check thresholds for the Live / Slow / Down badges. */
const SLOW_UPTIME = 99;
const SLOW_LATENCY_MS = 1000;
const HEALTH_WINDOW_DAYS = 1;

const COUNTRIES = countrySchema.options;

/** Percent change, or null when there is nothing to compare with. */
export const changePct = (value: number, previous: number) => (previous > 0 ? Math.round(((value - previous) / previous) * 1000) / 10 : null);

/** Shared queries for Dashboard, Live Activity and Analytics. Amounts stay per currency. */
@Injectable()
export class Metrics {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  now() {
    return this.clock.now();
  }

  /** Currencies with merchant payments in the last 30 days, by number of payments. */
  async currencies(scope: Scope): Promise<Currency[]> {
    const rows = await this.prisma.payment.groupBy({
      by: ['currency'],
      where: { ...paymentsIn(scope), createdAt: { gte: addDays(this.now(), -30) } },
      _count: { _all: true },
    });
    return rows.sort((a, b) => b._count._all - a._count._all).map((r) => r.currency as Currency);
  }

  /** The asked currency, else the busiest one, else SGD. */
  pick(asked: Currency | undefined, currencies: Currency[]): Currency {
    return asked ?? currencies[0] ?? 'SGD';
  }

  /** Succeeded volume (in `currency`) and count. */
  async volume(scope: Scope, currency: Currency, p: Period): Promise<{ amount: number; count: number }> {
    const r = await this.prisma.payment.aggregate({ where: { ...succeededIn(scope, p), currency }, _sum: { amount: true }, _count: { _all: true } });
    return { amount: Number(r._sum.amount ?? 0n), count: r._count._all };
  }

  /** Succeeded payments in any currency. */
  succeededCount(scope: Scope, p: Period): Promise<number> {
    return this.prisma.payment.count({ where: succeededIn(scope, p) });
  }

  /** Succeeded share of payments created in the period that reached a final outcome; null without any. */
  async successRate(scope: Scope, p: Period): Promise<number | null> {
    const rows = await this.prisma.payment.groupBy({
      by: ['status'],
      where: { ...paymentsIn(scope), createdAt: { gte: p.from, lt: p.to }, status: { in: ['succeeded', 'failed'] } },
      _count: { _all: true },
    });
    const n = (s: string) => rows.find((r) => r.status === s)?._count._all ?? 0;
    const total = n('succeeded') + n('failed');
    return total ? Math.round((n('succeeded') / total) * 1000) / 10 : null;
  }

  /** Average succeeded payment in `currency`, minor units; null without payments. */
  async average(scope: Scope, currency: Currency, p: Period): Promise<number | null> {
    const v = await this.volume(scope, currency, p);
    return v.count ? Math.round(v.amount / v.count) : null;
  }

  /**
   * Per launch country: succeeded count (any currency) and volume in the country's own
   * currency, with each country's share of all transactions and its change on `previous`.
   */
  async byCountry(scope: Scope, p: Period, previous: Period): Promise<CountryVolume[]> {
    const group = (period: Period) =>
      this.prisma.payment.groupBy({ by: ['country', 'currency'], where: succeededIn(scope, period), _sum: { amount: true }, _count: { _all: true } });
    const [now, before] = await Promise.all([group(p), group(previous)]);
    const total = now.reduce((n, r) => n + r._count._all, 0);
    return COUNTRIES.map((country: Country) => {
      const rows = now.filter((r) => r.country === country);
      const count = rows.reduce((n, r) => n + r._count._all, 0);
      const local = rows.find((r) => r.currency === COUNTRY_CURRENCY[country]);
      const prev = before.filter((r) => r.country === country).reduce((n, r) => n + r._count._all, 0);
      return {
        country,
        currency: COUNTRY_CURRENCY[country],
        volume: Number(local?._sum.amount ?? 0n),
        count,
        sharePct: total ? Math.round((count / total) * 1000) / 10 : 0,
        changePct: changePct(count, prev),
      };
    }).sort((a, b) => b.count - a.count);
  }

  /** Active vendors with uptime and latency from the last day of health checks. */
  async vendorHealth(): Promise<VendorHealthRow[]> {
    const since = addDays(this.now(), -HEALTH_WINDOW_DAYS);
    const vendors = await this.prisma.vendor.findMany({ where: { status: 'ACTIVE' }, orderBy: { name: 'asc' }, select: { id: true, name: true, countries: true } });
    const [totals, oks, latest] = await Promise.all([
      this.prisma.vendorHealthCheck.groupBy({ by: ['vendorId'], where: { checkedAt: { gte: since } }, _count: { _all: true } }),
      this.prisma.vendorHealthCheck.groupBy({ by: ['vendorId'], where: { checkedAt: { gte: since }, ok: true }, _count: { _all: true }, _avg: { latencyMs: true } }),
      Promise.all(vendors.map((v) => this.prisma.vendorHealthCheck.findFirst({ where: { vendorId: v.id }, orderBy: { checkedAt: 'desc' }, select: { ok: true } }))),
    ]);
    return vendors.map((v, i) => {
      const total = totals.find((t) => t.vendorId === v.id)?._count._all ?? 0;
      const ok = oks.find((t) => t.vendorId === v.id);
      const uptime = total ? Math.round(((ok?._count._all ?? 0) / total) * 1000) / 10 : null;
      const latencyMs = ok?._avg.latencyMs != null ? Math.round(ok._avg.latencyMs) : null;
      const last = latest[i];
      const status: VendorHealthRow['status'] = !last
        ? 'unknown'
        : !last.ok
          ? 'down'
          : (uptime !== null && uptime < SLOW_UPTIME) || (latencyMs !== null && latencyMs > SLOW_LATENCY_MS)
            ? 'slow'
            : 'live';
      return { id: v.id, name: v.name, countries: v.countries as Country[], status, uptime, latencyMs };
    });
  }

  /** Subscription MRR in one currency (annual counted as 1/12); null when nothing bills in it. */
  async mrr(currency: Currency): Promise<number | null> {
    const subs = await this.prisma.subscription.findMany({ where: { status: { in: ['active', 'past_due'] }, currency }, select: { amount: true, cycle: true } });
    return subs.length ? subs.reduce((n, s) => n + monthlyEquivalent(Number(s.amount), s.cycle), 0) : null;
  }

  /**
   * Succeeded volume per time bucket (`unit` hour / day / week), in `currency`, from `from`.
   * Buckets without payments are returned as zero.
   */
  async series(scope: Scope, currency: Currency, unit: 'hour' | 'day' | 'week', from: Date, buckets: number) {
    // Epoch of a timestamp without time zone is its UTC wall clock, which is how Prisma stores DateTime.
    const rows = await this.prisma.$queryRaw<{ bucket: bigint; amount: bigint; count: bigint }[]>`
      SELECT EXTRACT(EPOCH FROM date_trunc(${unit}, p."succeededAt"))::bigint AS bucket, SUM(p."amount")::bigint AS amount, COUNT(*)::bigint AS count
      FROM "Payment" p JOIN "Merchant" m ON m."id" = p."merchantId"
      WHERE p."mode" = ${scope.mode}::"PaymentMode" AND p."status" = 'succeeded' AND p."currency" = ${currency}
        AND p."succeededAt" >= ${from} AND m."isPlatform" = false
        AND ${scope.merchantId ? Prisma.sql`p."merchantId" = ${scope.merchantId}` : Prisma.sql`true`}
      GROUP BY 1`;
    const byStart = new Map(rows.map((r) => [Number(r.bucket) * 1000, r]));
    const stepMs = { hour: 3_600_000, day: 86_400_000, week: 7 * 86_400_000 }[unit];
    return Array.from({ length: buckets }, (_, i) => {
      const start = new Date(from.getTime() + i * stepMs);
      const r = byStart.get(start.getTime());
      return { start: start.toISOString(), amount: Number(r?.amount ?? 0n), count: Number(r?.count ?? 0n) };
    });
  }
}

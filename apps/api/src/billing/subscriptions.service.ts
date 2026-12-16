import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type Subscription } from '@payvo/db';
import {
  COUNTRY_CURRENCY,
  CUSTOM_PLAN_CHOICE,
  monthlyEquivalent,
  type BillableMerchant,
  type BillingCycle,
  type Country,
  type CreateSubscription,
  type Currency,
  type MoneyTotal,
  type SubscriptionList,
  type SubscriptionListQuery,
  type SubscriptionStats,
  type SubscriptionView,
  type UpdateSubscription,
} from '@payvo/schemas';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { apiError, notFound } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { BillingJobs } from './billing-jobs.js';
import { addDays, startOfUtcDay, utcDay } from '../common/dates.js';
import { toSubscriptionView, type SubscriptionRow } from './billing-views.js';
import { BILLING_STATUSES, PlansService } from './plans.service.js';

const INCLUDE = { merchant: { select: { id: true, legalName: true, country: true } }, plan: { select: { id: true, name: true, custom: true } } } as const;

/**
 * Merchant subscriptions (Admin → Subscriptions). One per merchant, billed in the merchant's
 * local currency from its start date. Approval starts the plan chosen in onboarding.
 */
@Injectable()
export class SubscriptionsService {
  private readonly log = new Logger(SubscriptionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly jobs: BillingJobs,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  async list(q: SubscriptionListQuery): Promise<SubscriptionList> {
    const [rows, open, stats] = await Promise.all([
      this.prisma.subscription.findMany({ where: q.status ? { status: q.status } : {}, include: INCLUDE, orderBy: { createdAt: 'desc' }, take: 500 }),
      this.prisma.invoice.groupBy({ by: ['subscriptionId'], where: { status: 'open' }, _count: true }),
      this.stats(),
    ]);
    const openBy = new Map(open.map((o) => [o.subscriptionId, o._count]));
    return { stats, data: rows.map((s) => toSubscriptionView(s, openBy.get(s.id) ?? 0)) };
  }

  /** Approved merchants without a subscription, for "Add Subscription". */
  async billableMerchants(): Promise<BillableMerchant[]> {
    const rows = await this.prisma.merchant.findMany({
      where: { status: 'APPROVED', isPlatform: false, subscription: null },
      select: { id: true, legalName: true, country: true },
      orderBy: { legalName: 'asc' },
    });
    return rows.map((m) => ({ id: m.id, legalName: m.legalName, country: m.country as Country, currency: COUNTRY_CURRENCY[m.country as Country] }));
  }

  async create(input: CreateSubscription, actor: Actor, meta?: RequestMeta): Promise<SubscriptionView> {
    const today = startOfUtcDay(this.clock.now());
    const start = utcDay(input.startDate);
    if (start < today) throw invalidStart('The start date cannot be in the past');

    const merchant = await this.prisma.merchant.findUnique({ where: { id: input.merchantId } });
    if (!merchant || merchant.isPlatform) throw notFound('Merchant');
    if (merchant.status !== 'APPROVED') throw apiError(409, 'INVALID_STATE', 'Only approved merchants can be subscribed');
    const currency = COUNTRY_CURRENCY[merchant.country as Country];

    let sub: Subscription;
    try {
      sub = await this.prisma.$transaction(async (tx) => {
        const { amount } = await this.plans.priceFor(tx, input.planId, currency, input.cycle);
        const created = await tx.subscription.create({
          data: {
            merchantId: merchant.id,
            planId: input.planId,
            cycle: input.cycle,
            currency,
            amount,
            startDate: start,
            anchorDay: start.getUTCDate(),
            nextBillingAt: start,
            createdById: actor.id ?? null,
            createdAt: this.clock.now(),
          },
        });
        await this.audit.record(
          {
            actor,
            merchantId: merchant.id,
            action: 'subscription.created',
            entityType: 'Subscription',
            entityId: created.id,
            after: { merchantId: merchant.id, planId: input.planId, cycle: input.cycle, currency, amount: Number(amount), startDate: input.startDate },
            meta,
          },
          tx,
        );
        return created;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw apiError(409, 'SUBSCRIPTION_EXISTS', `${merchant.legalName} already has a subscription. Edit it instead.`);
      }
      throw e;
    }
    await this.jobs.billNow(sub.id);
    return this.get(sub.id);
  }

  /**
   * Plan and cycle changes take effect from the next invoice (no proration), at the plan's
   * current price. The start date moves only before the first invoice. Cancelling stops
   * billing at once; re-activating starts a new period today.
   */
  async update(id: string, input: UpdateSubscription, actor: Actor, meta?: RequestMeta): Promise<SubscriptionView> {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.subscription.findUnique({ where: { id } });
      if (!before) throw notFound('Subscription');
      const data: Prisma.SubscriptionUncheckedUpdateInput = {};
      const now = this.clock.now();

      const planId = input.planId ?? before.planId;
      const cycle: BillingCycle = input.cycle ?? before.cycle;
      if (planId !== before.planId || cycle !== before.cycle) {
        const { amount } = await this.plans.priceFor(tx, planId, before.currency as Currency, cycle, planId === before.planId);
        Object.assign(data, { planId, cycle, amount });
      }

      if (input.startDate !== undefined && input.startDate !== before.startDate.toISOString().slice(0, 10)) {
        if (before.currentPeriodStart) throw invalidStart('The start date cannot change after the first invoice');
        const start = utcDay(input.startDate);
        if (start < startOfUtcDay(now)) throw invalidStart('The start date cannot be in the past');
        Object.assign(data, { startDate: start, anchorDay: start.getUTCDate(), nextBillingAt: start });
      }

      if (input.status && input.status !== before.status) {
        if (input.status === 'canceled') Object.assign(data, { status: 'canceled', canceledAt: now, nextBillingAt: null, pastDueAt: null });
        else if (before.status === 'past_due') Object.assign(data, { status: 'active', pastDueAt: null });
        else {
          // Re-activating a canceled subscription: a new period starts today.
          const today = startOfUtcDay(now);
          Object.assign(data, { status: 'active', canceledAt: null, nextBillingAt: today, anchorDay: today.getUTCDate() });
        }
      }
      if (!Object.keys(data).length) return;

      await tx.subscription.update({ where: { id }, data });
      await this.audit.record(
        {
          actor,
          merchantId: before.merchantId,
          action: 'subscription.updated',
          entityType: 'Subscription',
          entityId: id,
          before: { planId: before.planId, cycle: before.cycle, amount: Number(before.amount), status: before.status, startDate: before.startDate.toISOString() },
          after: JSON.parse(JSON.stringify(data, (_, v: unknown) => (typeof v === 'bigint' ? Number(v) : v))) as Prisma.InputJsonValue,
          meta,
        },
        tx,
      );
    });
    await this.jobs.billNow(id);
    return this.get(id);
  }

  /**
   * After approval: start the plan the merchant chose in onboarding, from today. Returns false
   * (and leaves it to an admin) for custom requests or a plan no longer offered.
   */
  async startFromApplication(merchantId: string, actor: Actor): Promise<boolean> {
    const onboarding = await this.prisma.merchantOnboarding.findUnique({ where: { merchantId }, select: { plan: true } });
    const choice = (onboarding?.plan ?? {}) as { planId?: string; cycle?: BillingCycle };
    if (!choice.planId || choice.planId === CUSTOM_PLAN_CHOICE || !choice.cycle) return false;
    try {
      await this.create({ merchantId, planId: choice.planId, cycle: choice.cycle, startDate: this.clock.now().toISOString().slice(0, 10) }, actor);
      return true;
    } catch (e) {
      // Approval stands either way; the merchant appears under "Add Subscription".
      this.log.warn(`Could not start the chosen plan for ${merchantId}: ${(e as Error).message}`);
      return false;
    }
  }

  private async get(id: string): Promise<SubscriptionView> {
    const [s, open] = await Promise.all([
      this.prisma.subscription.findUniqueOrThrow({ where: { id }, include: INCLUDE }),
      this.prisma.invoice.count({ where: { subscriptionId: id, status: 'open' } }),
    ]);
    return toSubscriptionView(s as SubscriptionRow, open);
  }

  private async stats(): Promise<SubscriptionStats> {
    const now = this.clock.now();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const billing = { status: { in: [...BILLING_STATUSES] } };
    const [subs, newThisMonth, churnedThisMonth, renewalsThisWeek] = await Promise.all([
      this.prisma.subscription.findMany({ where: billing, select: { amount: true, currency: true, cycle: true, status: true } }),
      this.prisma.subscription.count({ where: { ...billing, createdAt: { gte: monthStart } } }),
      this.prisma.subscription.count({ where: { status: 'canceled', canceledAt: { gte: monthStart } } }),
      this.prisma.subscription.count({ where: { ...billing, nextBillingAt: { gt: now, lte: addDays(now, 7) } } }),
    ]);
    // Amounts in different currencies can't be compared: order by how many subscriptions bill in each.
    const mrr = new Map<Currency, MoneyTotal & { subscriptions: number }>();
    for (const s of subs) {
      const t = mrr.get(s.currency as Currency) ?? { currency: s.currency as Currency, amount: 0, subscriptions: 0 };
      mrr.set(t.currency, { ...t, amount: t.amount + monthlyEquivalent(Number(s.amount), s.cycle), subscriptions: t.subscriptions + 1 });
    }
    return {
      mrr: [...mrr.values()].sort((a, b) => b.subscriptions - a.subscriptions || a.currency.localeCompare(b.currency)).map(({ currency, amount }) => ({ currency, amount })),
      active: subs.length,
      newThisMonth,
      churnedThisMonth,
      renewalsThisWeek,
      pastDue: subs.filter((s) => s.status === 'past_due').length,
    };
  }
}

const invalidStart = (message: string) => apiError(400, 'VALIDATION_FAILED', message, { issues: [{ path: 'startDate', message }] });

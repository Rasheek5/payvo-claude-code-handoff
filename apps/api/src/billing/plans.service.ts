import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { PlanPrice } from '@payvo/db';
import { planInputSchema, type BillingCycle, type Currency, type PlanOffer, type PlanView } from '@payvo/schemas';
import type { z } from 'zod';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { apiError, notFound } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService, type Db } from '../prisma/prisma.service.js';
import { planFeatures, toPlanView } from './billing-views.js';

type PlanInput = z.output<typeof planInputSchema>;

/** Subscriptions that still bill (and so count as a plan's subscribers). */
export const BILLING_STATUSES = ['active', 'past_due'] as const;

/**
 * Plans and their local-currency prices (owner decision 2026-12-13). Standard plans are offered
 * in onboarding to merchants whose currency they are priced in; custom plans are only assigned
 * by admins. Price edits apply to new subscriptions: existing ones keep their snapshot.
 */
@Injectable()
export class PlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<PlanView[]> {
    const [plans, counts] = await Promise.all([
      this.prisma.plan.findMany({ include: { prices: true }, orderBy: [{ custom: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.subscription.groupBy({ by: ['planId'], where: { status: { in: [...BILLING_STATUSES] } }, _count: true }),
    ]);
    const subscribers = new Map(counts.map((c) => [c.planId, c._count]));
    return plans.map((p) => toPlanView(p, subscribers.get(p.id) ?? 0));
  }

  /** Admin "+ Add Custom Plan". */
  async create(input: PlanInput, actor: Actor, meta: RequestMeta): Promise<PlanView> {
    const id = `plan_${randomBytes(6).toString('hex')}`;
    const plan = await this.prisma.$transaction(async (tx) => {
      const last = await tx.plan.aggregate({ _max: { sortOrder: true } });
      const created = await tx.plan.create({
        data: { id, custom: true, sortOrder: (last._max.sortOrder ?? 0) + 1, ...this.fields(input), prices: { create: this.prices(input) } },
        include: { prices: true },
      });
      await this.audit.record({ actor, action: 'plan.created', entityType: 'Plan', entityId: id, after: this.auditView(input), meta }, tx);
      return created;
    });
    return toPlanView(plan, 0);
  }

  /** Edit Plan: replaces name, features, limit, prices and the active flag. */
  async update(id: string, input: PlanInput, actor: Actor, meta: RequestMeta): Promise<PlanView> {
    const plan = await this.prisma.$transaction(async (tx) => {
      const before = await tx.plan.findUnique({ where: { id }, include: { prices: true } });
      if (!before) throw notFound('Plan');
      await tx.planPrice.deleteMany({ where: { planId: id } });
      const updated = await tx.plan.update({
        where: { id },
        data: { ...this.fields(input), prices: { create: this.prices(input) } },
        include: { prices: true },
      });
      await this.audit.record(
        {
          actor,
          action: 'plan.updated',
          entityType: 'Plan',
          entityId: id,
          before: { name: before.name, active: before.active, prices: before.prices.map(priceAudit) },
          after: this.auditView(input),
          meta,
        },
        tx,
      );
      return updated;
    });
    const subscribers = await this.prisma.subscription.count({ where: { planId: id, status: { in: [...BILLING_STATUSES] } } });
    return toPlanView(plan, subscribers);
  }

  /** Standard, active plans priced in `currency`, for onboarding. */
  async offersFor(currency: Currency): Promise<PlanOffer[]> {
    const plans = await this.prisma.plan.findMany({
      where: { custom: false, active: true, prices: { some: { currency } } },
      include: { prices: { where: { currency } } },
      orderBy: { sortOrder: 'asc' },
    });
    return plans.map((p) => ({
      id: p.id,
      name: p.name,
      popular: p.popular,
      features: planFeatures(p),
      currency,
      monthly: Number(p.prices[0]!.monthly),
      annual: Number(p.prices[0]!.annual),
    }));
  }

  /**
   * The price of one period on `planId` in `currency`. 422 PLAN_UNAVAILABLE if the plan is
   * inactive (unless `allowInactive`, for a subscription already on it) or not priced there.
   */
  async priceFor(db: Db, planId: string, currency: Currency, cycle: BillingCycle, allowInactive = false): Promise<{ amount: bigint; planName: string }> {
    const plan = await db.plan.findUnique({ where: { id: planId }, include: { prices: { where: { currency } } } });
    if (!plan) throw notFound('Plan');
    if (!plan.active && !allowInactive) throw apiError(422, 'PLAN_UNAVAILABLE', `${plan.name} is not active`);
    const price = plan.prices[0];
    if (!price) throw apiError(422, 'PLAN_UNAVAILABLE', `${plan.name} has no ${currency} price. Add one in Edit Plan first.`);
    return { amount: cycle === 'annual' ? price.annual : price.monthly, planName: plan.name };
  }

  /** id -> name, for labelling plan choices. */
  async names(): Promise<Map<string, string>> {
    const plans = await this.prisma.plan.findMany({ select: { id: true, name: true } });
    return new Map(plans.map((p) => [p.id, p.name]));
  }

  private fields(input: PlanInput) {
    return {
      name: input.name,
      active: input.active,
      features: input.features,
      monthlyTransactionLimit: input.monthlyTransactionLimit,
    };
  }

  private prices(input: PlanInput) {
    return input.prices.map((p) => ({ currency: p.currency, monthly: BigInt(p.monthly), annual: BigInt(p.annual) }));
  }

  private auditView(input: PlanInput) {
    return { name: input.name, active: input.active, prices: input.prices };
  }
}

const priceAudit = (p: PlanPrice) => ({ currency: p.currency, monthly: Number(p.monthly), annual: Number(p.annual) });

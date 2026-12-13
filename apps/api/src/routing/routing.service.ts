import { Injectable } from '@nestjs/common';
import type { Prisma } from '@payvo/db';
import {
  CREDENTIAL_TYPES_FOR_MODE,
  routingRuleSchema,
  type Country,
  type Currency,
  type PaymentMethod,
  type RouteQuery,
  type RouteResolution,
  type RouteSkipReason,
  type RoutingRuleView,
} from '@payvo/schemas';
import type { z } from 'zod';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { apiError, notFound } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService, type Db } from '../prisma/prisma.service.js';

type RuleInput = z.output<typeof routingRuleSchema>;
const ENTITY = 'RoutingRule';
const VENDOR_SELECT = { id: true, name: true, status: true, countries: true, methods: true } as const;
const INCLUDE = { primaryVendor: { select: VENDOR_SELECT }, fallbackVendor: { select: VENDOR_SELECT } } as const;
type RuleRow = Prisma.RoutingRuleGetPayload<{ include: typeof INCLUDE }>;
type RoutedVendor = Prisma.VendorGetPayload<{ select: typeof VENDOR_SELECT }>;

/**
 * The Mapper: which vendor handles (country, method, currency), with an optional fallback.
 * `resolve` is what the payments core calls to pick vendors in order.
 */
@Injectable()
export class RoutingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<RoutingRuleView[]> {
    const rules = await this.prisma.routingRule.findMany({ include: INCLUDE, orderBy: [{ country: 'asc' }, { method: 'asc' }, { currency: 'asc' }] });
    return rules.map(toView);
  }

  async create(actor: Actor, input: RuleInput, meta: RequestMeta): Promise<RoutingRuleView> {
    return this.prisma.$transaction(async (tx) => {
      await this.assertVendorsFit(tx, input);
      const existing = await tx.routingRule.findUnique({ where: { country_method_currency: { country: input.country, method: input.method, currency: input.currency } } });
      if (existing) throw apiError(409, 'RULE_EXISTS', 'A rule for this country, method and currency already exists. Edit it instead.');
      const rule = await tx.routingRule.create({ data: { ...input, updatedById: actor.id! }, include: INCLUDE });
      await this.audit.record({ actor, action: 'routing.rule_created', entityType: ENTITY, entityId: rule.id, after: auditable(rule), meta }, tx);
      return toView(rule);
    });
  }

  /** Country, method and currency identify a rule; an update changes the vendors and the enabled flag. */
  async update(actor: Actor, id: string, input: RuleInput, meta: RequestMeta): Promise<RoutingRuleView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.findOrThrow(tx, id);
      if (before.country !== input.country || before.method !== input.method || before.currency !== input.currency) {
        throw apiError(400, 'VALIDATION_FAILED', 'Country, method and currency of a rule cannot change. Create a new rule instead.');
      }
      await this.assertVendorsFit(tx, input);
      const rule = await tx.routingRule.update({
        where: { id },
        data: { primaryVendorId: input.primaryVendorId, fallbackVendorId: input.fallbackVendorId, enabled: input.enabled, updatedById: actor.id! },
        include: INCLUDE,
      });
      await this.audit.record({ actor, action: 'routing.rule_updated', entityType: ENTITY, entityId: id, before: auditable(before), after: auditable(rule), meta }, tx);
      return toView(rule);
    });
  }

  async remove(actor: Actor, id: string, meta: RequestMeta): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const rule = await this.findOrThrow(tx, id);
      await tx.routingRule.delete({ where: { id } });
      await this.audit.record({ actor, action: 'routing.rule_deleted', entityType: ENTITY, entityId: id, before: auditable(rule), meta }, tx);
    });
  }

  /**
   * Vendors to try for a payment, in order. A vendor is usable when it is ACTIVE, holds an active
   * credential (for `mode`, if given) and has a fee for the method in the payment currency; the method must be
   * enabled for the country on the Pay Methods screen.
   */
  async resolve(query: RouteQuery): Promise<RouteResolution> {
    const result: RouteResolution = { query, candidates: [], skipped: [] };
    const { country, method, currency } = query;
    const [rule, setting] = await Promise.all([
      this.prisma.routingRule.findUnique({ where: { country_method_currency: { country, method, currency } }, include: INCLUDE }),
      this.prisma.methodSetting.findUnique({ where: { country_method: { country, method } } }),
    ]);
    if (!setting?.enabled) return { ...result, skipped: [{ vendorId: null, name: null, reason: 'METHOD_DISABLED' }] };
    if (!rule) return { ...result, skipped: [{ vendorId: null, name: null, reason: 'NO_RULE' }] };
    if (!rule.enabled) return { ...result, skipped: [{ vendorId: null, name: null, reason: 'RULE_DISABLED' }] };

    const ordered = [
      { vendor: rule.primaryVendor, as: 'primary' as const },
      ...(rule.fallbackVendor ? [{ vendor: rule.fallbackVendor, as: 'fallback' as const }] : []),
    ];
    const vendorIds = ordered.map((o) => o.vendor.id);
    const [credentials, fees] = await Promise.all([
      this.prisma.vendorCredential.findMany({
        where: { vendorId: { in: vendorIds }, revokedAt: null, ...(query.mode ? { type: { in: [...CREDENTIAL_TYPES_FOR_MODE[query.mode]] } } : {}) },
        select: { vendorId: true },
      }),
      this.prisma.vendorFee.findMany({ where: { vendorId: { in: vendorIds }, method, currency }, select: { vendorId: true } }),
    ]);
    const withCredentials = new Set(credentials.map((c) => c.vendorId));
    const withFees = new Set(fees.map((f) => f.vendorId));
    for (const { vendor, as } of ordered) {
      const skip = (reason: RouteSkipReason) => result.skipped.push({ vendorId: vendor.id, name: vendor.name, reason });
      if (vendor.status !== 'ACTIVE') skip('VENDOR_NOT_ACTIVE');
      else if (!withCredentials.has(vendor.id)) skip('VENDOR_NO_CREDENTIAL');
      else if (!withFees.has(vendor.id)) skip('VENDOR_NO_FEE');
      else result.candidates.push({ vendorId: vendor.id, name: vendor.name, as });
    }
    return result;
  }

  private async assertVendorsFit(db: Db, input: RuleInput) {
    const ids = [input.primaryVendorId, ...(input.fallbackVendorId ? [input.fallbackVendorId] : [])];
    const vendors = await db.vendor.findMany({ where: { id: { in: ids } }, select: VENDOR_SELECT });
    const check = (id: string, path: string) => {
      const v = vendors.find((x) => x.id === id);
      if (!v) throw apiError(400, 'VALIDATION_FAILED', 'Invalid rule', { issues: [{ path, message: 'Unknown vendor' }] });
      if (!supports(v, input.country, input.method)) {
        throw apiError(422, 'VENDOR_UNSUPPORTED', `${v.name} does not support ${input.method} in ${input.country}`, {
          issues: [{ path, message: `Doesn't support ${input.method} in ${input.country}` }],
        });
      }
    };
    check(input.primaryVendorId, 'primaryVendorId');
    if (input.fallbackVendorId) check(input.fallbackVendorId, 'fallbackVendorId');
  }

  private async findOrThrow(db: Db, id: string): Promise<RuleRow> {
    const rule = await db.routingRule.findUnique({ where: { id }, include: INCLUDE });
    if (!rule) throw notFound('Routing rule');
    return rule;
  }
}

const supports = (v: RoutedVendor, country: Country, method: PaymentMethod) => v.countries.includes(country) && v.methods.includes(method);

const vendorRef = (v: RoutedVendor) => ({ id: v.id, name: v.name, status: v.status });

function toView(r: RuleRow): RoutingRuleView {
  return {
    id: r.id,
    country: r.country as Country,
    method: r.method as PaymentMethod,
    currency: r.currency as Currency,
    primary: vendorRef(r.primaryVendor),
    fallback: r.fallbackVendor ? vendorRef(r.fallbackVendor) : null,
    enabled: r.enabled,
    updatedAt: r.updatedAt.toISOString(),
  };
}

const auditable = (r: RuleRow) => ({
  country: r.country,
  method: r.method,
  currency: r.currency,
  primary: r.primaryVendor.name,
  fallback: r.fallbackVendor?.name ?? null,
  enabled: r.enabled,
});

import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@payvo/db';
import {
  COUNTRY_METHODS,
  toMinor,
  vendorCreateSchema,
  vendorFeesUpdateSchema,
  vendorUpdateSchema,
  type Country,
  type Currency,
  type PaymentMethod,
  type VendorDetail,
  type VendorSummary,
} from '@payvo/schemas';
import type { z } from 'zod';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { apiError, notFound } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { ENV, type Env } from '../config/env.js';
import { PrismaService, type Db } from '../prisma/prisma.service.js';
import { baseUrlOf, toCheckView, toCredentialView, toFeeView, toSummary, type VendorRow } from './vendor-views.js';

type CreateInput = z.output<typeof vendorCreateSchema>;
type UpdateInput = z.output<typeof vendorUpdateSchema>;
type FeesInput = z.output<typeof vendorFeesUpdateSchema>;

const ENTITY = 'Vendor';
const STATS_WINDOW_DAYS = 30;
const RECENT_CHECKS = 20;
const MERCHANTS_SHOWN = 50;
const INCLUDE = {
  fees: { orderBy: [{ method: 'asc' }, { currency: 'asc' }] },
  credentials: { select: { revokedAt: true } },
} satisfies Prisma.VendorInclude;

/** Vendors: records, capabilities (countries/methods), status and fee schedule. Credentials live in VendorCredentialsService. */
@Injectable()
export class VendorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async list(): Promise<VendorSummary[]> {
    const vendors = await this.prisma.vendor.findMany({ include: INCLUDE, orderBy: { createdAt: 'asc' } });
    const checks = await this.prisma.vendorHealthCheck.findMany({
      where: { checkedAt: { gte: this.windowStart() } },
      select: { vendorId: true, ok: true, latencyMs: true },
    });
    return vendors.map((v) => toSummary(v, checks.filter((c) => c.vendorId === v.id)));
  }

  async get(id: string): Promise<VendorDetail> {
    const v = await this.findOrThrow(this.prisma, id);
    const [credentials, checks, rules, traffic] = await Promise.all([
      this.prisma.vendorCredential.findMany({ where: { vendorId: id }, orderBy: { createdAt: 'desc' } }),
      this.prisma.vendorHealthCheck.findMany({ where: { vendorId: id, checkedAt: { gte: this.windowStart() } }, orderBy: { checkedAt: 'desc' } }),
      this.prisma.routingRule.findMany({
        where: { OR: [{ primaryVendorId: id }, { fallbackVendorId: id }] },
        orderBy: [{ country: 'asc' }, { method: 'asc' }],
      }),
      this.prisma.payment.groupBy({
        by: ['merchantId'],
        where: { vendorId: id },
        _count: { _all: true },
        _max: { createdAt: true },
        orderBy: { _count: { merchantId: 'desc' } },
        take: MERCHANTS_SHOWN,
      }),
    ]);
    const merchantNames = new Map(
      (await this.prisma.merchant.findMany({ where: { id: { in: traffic.map((t) => t.merchantId) } }, select: { id: true, legalName: true } })).map((m) => [m.id, m.legalName]),
    );
    const creators = await this.adminEmails(credentials.map((c) => c.createdById));
    const lastCheckOf = (credentialId: string) => checks.find((c) => c.credentialId === credentialId) ?? null;

    return {
      ...toSummary(v, checks),
      notes: v.notes,
      baseUrl: baseUrlOf(v.adapter),
      webhookUrl: `${this.env.API_PUBLIC_URL.replace(/\/$/, '')}/webhooks/vendors/${v.slug}`,
      fees: v.fees.map(toFeeView),
      credentials: credentials.map((c) => toCredentialView(c, creators.get(c.createdById) ?? null, lastCheckOf(c.id))),
      recentChecks: checks.slice(0, RECENT_CHECKS).map(toCheckView),
      routes: rules.map((r) => ({
        id: r.id,
        country: r.country as Country,
        method: r.method as PaymentMethod,
        currency: r.currency as Currency,
        as: r.primaryVendorId === id ? ('primary' as const) : ('fallback' as const),
      })),
      merchants: traffic.map((t) => ({
        id: t.merchantId,
        legalName: merchantNames.get(t.merchantId) ?? t.merchantId,
        payments: t._count._all,
        lastPaymentAt: t._max.createdAt!.toISOString(),
      })),
    };
  }

  async create(actor: Actor, input: CreateInput, meta: RequestMeta): Promise<VendorDetail> {
    assertMethodsFitCountries(input.countries, input.methods);
    const id = await this.prisma.$transaction(async (tx) => {
      if (await tx.vendor.findUnique({ where: { slug: input.slug } })) {
        throw apiError(409, 'SLUG_TAKEN', 'A vendor with this slug already exists', { issues: [{ path: 'slug', message: 'Already in use' }] });
      }
      const v = await tx.vendor.create({ data: { ...input, createdById: actor.id! } });
      await this.audit.record({ actor, action: 'vendor.created', entityType: ENTITY, entityId: v.id, after: auditable(v), meta }, tx);
      return v.id;
    });
    return this.get(id);
  }

  /**
   * Guardrails: going ACTIVE needs an active credential; countries/methods still used by
   * routing rules can't be removed (edit the rules first).
   */
  async update(actor: Actor, id: string, input: UpdateInput, meta: RequestMeta): Promise<VendorDetail> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.findOrThrow(tx, id);
      const countries = (input.countries ?? before.countries) as Country[];
      const methods = (input.methods ?? before.methods) as PaymentMethod[];
      assertMethodsFitCountries(countries, methods);

      if (input.status === 'ACTIVE' && before.status !== 'ACTIVE' && !before.credentials.some((c) => !c.revokedAt)) {
        throw apiError(409, 'INVALID_STATE', 'Add an active credential before activating this vendor');
      }
      const orphaned = await tx.routingRule.findMany({
        where: {
          OR: [{ primaryVendorId: id }, { fallbackVendorId: id }],
          NOT: { country: { in: countries }, method: { in: methods } },
        },
      });
      if (orphaned.length) {
        const list = orphaned.map((r) => `${r.country}/${r.method}/${r.currency}`).join(', ');
        throw apiError(409, 'VENDOR_IN_USE', `Routing rules still use this vendor for: ${list}. Update those rules first.`);
      }
      const feesOutside = before.fees.filter((f) => !methods.includes(f.method as PaymentMethod));
      if (feesOutside.length) await tx.vendorFee.deleteMany({ where: { id: { in: feesOutside.map((f) => f.id) } } });

      const after = await tx.vendor.update({ where: { id }, data: input });
      await this.audit.record({ actor, action: 'vendor.updated', entityType: ENTITY, entityId: id, before: auditable(before), after: auditable(after), meta }, tx);
    });
    return this.get(id);
  }

  /** Replaces the whole fee schedule. Past transactions keep the fee they stored when processed. */
  async setFees(actor: Actor, id: string, input: FeesInput, meta: RequestMeta): Promise<VendorDetail> {
    await this.prisma.$transaction(async (tx) => {
      const vendor = await this.findOrThrow(tx, id);
      const rows = input.fees.map((f, i) => {
        if (!vendor.methods.includes(f.method)) {
          throw apiError(400, 'VALIDATION_FAILED', 'Invalid fee schedule', { issues: [{ path: `fees.${i}.method`, message: 'Vendor does not support this method' }] });
        }
        const fixedMinor = toMinor(f.fixed, f.currency);
        if (fixedMinor === null) {
          throw apiError(400, 'VALIDATION_FAILED', 'Invalid fee schedule', { issues: [{ path: `fees.${i}.fixed`, message: `Too many decimals for ${f.currency}` }] });
        }
        return { vendorId: id, method: f.method, percent: new Prisma.Decimal(f.percent), fixedMinor: BigInt(fixedMinor), currency: f.currency };
      });
      await tx.vendorFee.deleteMany({ where: { vendorId: id } });
      await tx.vendorFee.createMany({ data: rows });
      await this.audit.record(
        { actor, action: 'vendor.fees_updated', entityType: ENTITY, entityId: id, before: vendor.fees.map((f) => ({ ...toFeeView(f) })), after: input.fees, meta },
        tx,
      );
    });
    return this.get(id);
  }

  async findOrThrow(db: Db, id: string): Promise<VendorRow> {
    const v = await db.vendor.findUnique({ where: { id }, include: INCLUDE });
    if (!v) throw notFound('Vendor');
    return v;
  }

  private windowStart(): Date {
    return new Date(this.clock.now().getTime() - STATS_WINDOW_DAYS * 86_400_000);
  }

  private async adminEmails(ids: string[]): Promise<Map<string, string>> {
    const admins = await this.prisma.adminUser.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, email: true } });
    return new Map(admins.map((a) => [a.id, a.email]));
  }
}

/** Every method must exist in at least one of the vendor's countries (e.g. no UPI for a Singapore-only vendor). */
function assertMethodsFitCountries(countries: Country[], methods: PaymentMethod[]) {
  const offered = new Set(countries.flatMap((c) => COUNTRY_METHODS[c]));
  const bad = methods.filter((m) => !offered.has(m));
  if (bad.length) {
    throw apiError(400, 'VALIDATION_FAILED', 'Invalid vendor', {
      issues: [{ path: 'methods', message: `Not offered in the selected countries: ${bad.join(', ')}` }],
    });
  }
}

const auditable = (v: { name: string; slug: string; adapter: string; countries: string[]; methods: string[]; status: string; notes: string | null }) => ({
  name: v.name,
  slug: v.slug,
  adapter: v.adapter,
  countries: v.countries,
  methods: v.methods,
  status: v.status,
  notes: v.notes,
});

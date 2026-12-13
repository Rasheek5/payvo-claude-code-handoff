import { Injectable } from '@nestjs/common';
import { COUNTRY_METHODS, countrySchema, type Country, type MethodSettingView, type PaymentMethod } from '@payvo/schemas';
import { AuditService, type Actor } from '../audit/audit.service.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Pay Methods: switch a method on/off per country. Off (or never set) = not offered to merchants. */
@Injectable()
export class PaymentMethodsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<MethodSettingView[]> {
    const [settings, vendors, rules] = await Promise.all([
      this.prisma.methodSetting.findMany(),
      this.prisma.vendor.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true, countries: true, methods: true }, orderBy: { name: 'asc' } }),
      this.prisma.routingRule.findMany({ where: { enabled: true }, select: { country: true, method: true } }),
    ]);
    return countrySchema.options.flatMap((country) =>
      COUNTRY_METHODS[country].map((method) => ({
        country,
        method,
        enabled: settings.some((s) => s.country === country && s.method === method && s.enabled),
        vendors: vendors.filter((v) => v.countries.includes(country) && v.methods.includes(method)).map(({ id, name }) => ({ id, name })),
        routed: rules.some((r) => r.country === country && r.method === method),
      })),
    );
  }

  async set(actor: Actor, country: Country, method: PaymentMethod, enabled: boolean, meta: RequestMeta): Promise<MethodSettingView> {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.methodSetting.findUnique({ where: { country_method: { country, method } } });
      await tx.methodSetting.upsert({
        where: { country_method: { country, method } },
        create: { country, method, enabled, updatedById: actor.id! },
        update: { enabled, updatedById: actor.id! },
      });
      await this.audit.record(
        { actor, action: 'payment_method.updated', entityType: 'MethodSetting', entityId: `${country}:${method}`, before: { enabled: before?.enabled ?? false }, after: { enabled }, meta },
        tx,
      );
    });
    return (await this.list()).find((s) => s.country === country && s.method === method)!;
  }
}

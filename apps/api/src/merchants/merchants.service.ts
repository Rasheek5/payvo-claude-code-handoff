import { Injectable } from '@nestjs/common';
import type { MerchantDetail, MerchantStatus, MerchantSummary } from '@payvo/schemas';
import type { Country } from '@payvo/schemas';
import { notFound } from '../common/errors.js';
import { PrismaService } from '../prisma/prisma.service.js';

const INCLUDE = {
  users: { where: { role: 'OWNER' as const }, take: 1, orderBy: { createdAt: 'asc' as const } },
  subscription: { select: { status: true, plan: { select: { id: true, name: true, custom: true } } } },
};

/** The plan a merchant is billed on (none once canceled). */
const planOf = (m: { subscription: { status: string; plan: { id: string; name: string; custom: boolean } } | null }) =>
  m.subscription && m.subscription.status !== 'canceled' ? m.subscription.plan : null;

/** Read side of the Merchants screen (review and approval: Confirmations). */
@Injectable()
export class MerchantsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(status?: MerchantStatus): Promise<MerchantSummary[]> {
    const rows = await this.prisma.merchant.findMany({ where: { isPlatform: false, ...(status ? { status } : {}) }, include: INCLUDE, orderBy: { createdAt: 'desc' } });
    return rows.map((m) => ({
      id: m.id,
      legalName: m.legalName,
      country: m.country as Country,
      status: m.status,
      ownerEmail: m.users[0]?.email ?? null,
      plan: planOf(m),
      createdAt: m.createdAt.toISOString(),
    }));
  }

  async get(id: string): Promise<MerchantDetail> {
    const m = await this.prisma.merchant.findUnique({ where: { id }, include: INCLUDE });
    if (!m) throw notFound('Merchant');
    const counts = await this.prisma.payment.groupBy({ by: ['mode', 'status'], where: { merchantId: id }, _count: { _all: true } });
    const sum = (pred: (c: (typeof counts)[number]) => boolean) => counts.filter(pred).reduce((n, c) => n + c._count._all, 0);
    const owner = m.users[0];
    return {
      id: m.id,
      legalName: m.legalName,
      country: m.country as Country,
      status: m.status,
      ownerEmail: owner?.email ?? null,
      plan: planOf(m),
      createdAt: m.createdAt.toISOString(),
      owner: owner ? { name: owner.fullName, email: owner.email, status: owner.status } : null,
      expectedMonthlyVolume: m.expectedMonthlyVolume,
      stats: {
        payments: sum(() => true),
        succeeded: sum((c) => c.status === 'succeeded'),
        live: sum((c) => c.mode === 'live'),
        test: sum((c) => c.mode === 'test'),
      },
    };
  }
}

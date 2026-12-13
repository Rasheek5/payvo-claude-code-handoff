import type { Prisma, VendorHealthCheck } from '@payvo/db';
import {
  VENDOR_ADAPTER_INFO,
  fromMinor,
  type Country,
  type Currency,
  type HealthCheckView,
  type PaymentMethod,
  type VendorAdapterId,
  type VendorCredentialView,
  type VendorFeeView,
  type VendorStats,
  type VendorSummary,
} from '@payvo/schemas';

/** Prisma rows -> API views. Secrets never pass through here (only last4 / presence flags). */

export type VendorRow = Prisma.VendorGetPayload<{ include: { fees: true; credentials: { select: { revokedAt: true } } } }>;
export type CredentialRow = Prisma.VendorCredentialGetPayload<object>;

export function toSummary(v: VendorRow, checks: Pick<VendorHealthCheck, 'ok' | 'latencyMs'>[]): VendorSummary {
  return {
    id: v.id,
    slug: v.slug,
    name: v.name,
    adapter: v.adapter as VendorAdapterId,
    countries: v.countries as Country[],
    methods: v.methods as PaymentMethod[],
    status: v.status,
    activeCredentials: v.credentials.filter((c) => !c.revokedAt).length,
    stats: stats(v, checks),
    createdAt: v.createdAt.toISOString(),
  };
}

function stats(v: VendorRow, checks: Pick<VendorHealthCheck, 'ok' | 'latencyMs'>[]): VendorStats {
  const latencies = checks.filter((c) => c.ok && c.latencyMs !== null).map((c) => c.latencyMs!);
  const lowest = v.fees.reduce<Prisma.Decimal | null>((min, f) => (min === null || f.percent.lessThan(min) ? f.percent : min), null);
  return {
    uptime: checks.length ? checks.filter((c) => c.ok).length / checks.length : null,
    avgLatencyMs: latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null,
    lowestPercent: lowest?.toString() ?? null,
  };
}

export const toFeeView = (f: VendorRow['fees'][number]): VendorFeeView => ({
  method: f.method as PaymentMethod,
  percent: f.percent.toString(),
  fixed: fromMinor(Number(f.fixedMinor), f.currency as Currency),
  currency: f.currency as Currency,
});

export const toCheckView = (c: VendorHealthCheck): HealthCheckView => ({
  id: c.id,
  credentialId: c.credentialId,
  ok: c.ok,
  latencyMs: c.latencyMs,
  httpStatus: c.httpStatus,
  error: c.error,
  checkedAt: c.checkedAt.toISOString(),
});

export const toCredentialView = (c: CredentialRow, createdBy: string | null, lastCheck: VendorHealthCheck | null): VendorCredentialView => ({
  id: c.id,
  label: c.label,
  type: c.type,
  keyId: c.keyId,
  maskedSecret: `••••${c.secretLast4}`,
  hasWebhookSecret: c.encryptedWebhookSecret !== null,
  status: c.revokedAt ? 'revoked' : 'active',
  createdAt: c.createdAt.toISOString(),
  createdBy,
  lastCheck: lastCheck ? toCheckView(lastCheck) : null,
});

export const baseUrlOf = (adapter: string) => VENDOR_ADAPTER_INFO[adapter as VendorAdapterId].baseUrl;

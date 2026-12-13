import type { Prisma } from '@payvo/db';
import {
  MANDATE_BANKS,
  type AdminMandateView,
  type Currency,
  type MandateFrequency,
  type MandateMethod,
  type MandateView,
  type PublicMandateView,
  type VendorAdapterId,
} from '@payvo/schemas';
import { isoDay } from '../common/dates.js';

export const MANDATE_INCLUDE = {
  merchant: { select: { id: true, legalName: true } },
  account: { select: { id: true, name: true } },
  vendor: { select: { id: true, name: true, adapter: true } },
} as const;
export type MandateRow = Prisma.MandateGetPayload<{ include: typeof MANDATE_INCLUDE }>;

/** pay.payvo.io/m/<id>: the customer authorises the mandate here. */
export const mandateUrl = (checkoutAppUrl: string, id: string) => `${checkoutAppUrl.replace(/\/$/, '')}/m/${id}`;

export function toMandateView(m: MandateRow, checkoutAppUrl: string): MandateView {
  return {
    id: m.id,
    object: 'mandate',
    accountId: m.accountId,
    mode: m.mode,
    method: m.method as MandateMethod,
    status: m.status,
    currency: m.currency as Currency,
    maxAmount: Number(m.maxAmount),
    frequency: m.frequency as MandateFrequency,
    reference: m.reference,
    description: m.description,
    customerEmail: m.customerEmail,
    customerName: m.customerName,
    validUntil: m.validUntil ? isoDay(m.validUntil) : null,
    url: mandateUrl(checkoutAppUrl, m.id),
    returnUrl: m.returnUrl,
    metadata: m.metadata as Record<string, string>,
    processor: (m.vendor?.adapter as VendorAdapterId | undefined) ?? null,
    failure: m.failureCode ? { code: m.failureCode, message: m.failureMessage ?? '' } : null,
    createdAt: m.createdAt.toISOString(),
    activatedAt: m.activatedAt?.toISOString() ?? null,
    canceledAt: m.canceledAt?.toISOString() ?? null,
  };
}

export interface MandateCharges {
  count: number;
  succeededAmount: number;
  lastChargedAt: string | null;
}

export function toAdminMandateView(m: MandateRow, checkoutAppUrl: string, charges: MandateCharges): AdminMandateView {
  return {
    ...toMandateView(m, checkoutAppUrl),
    merchant: m.merchant,
    account: m.account,
    vendor: m.vendor ? { id: m.vendor.id, name: m.vendor.name } : null,
    vendorReference: m.vendorReference,
    bank: bankName(m),
    charges,
  };
}

/** The display name of the bank the customer chose; null before they chose one. */
function bankName(m: Pick<MandateRow, 'method' | 'bank'>): string | null {
  if (!m.bank) return null;
  return MANDATE_BANKS[m.method as MandateMethod].find((b) => b.id === m.bank)?.name ?? m.bank;
}

/** What the hosted page shows. No vendor ids, no customer email. */
export function toPublicMandateView(m: MandateRow): PublicMandateView {
  const method = m.method as MandateMethod;
  return {
    id: m.id,
    mode: m.mode,
    status: m.status,
    merchant: { name: m.merchant.legalName },
    method,
    currency: m.currency as Currency,
    maxAmount: Number(m.maxAmount),
    frequency: m.frequency as MandateFrequency,
    reference: m.reference,
    description: m.description,
    validUntil: m.validUntil ? isoDay(m.validUntil) : null,
    banks: m.status === 'pending' ? MANDATE_BANKS[method] : [],
    bank: bankName(m),
    returnUrl: m.returnUrl,
    failure: m.failureCode ? { code: m.failureCode, message: m.failureMessage ?? '' } : null,
  };
}

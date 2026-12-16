import type { Prisma } from '@payvo/db';
import type { AdminRefundView, Currency, RefundReason, RefundView } from '@payvo/schemas';

export type RefundRow = Prisma.RefundGetPayload<object>;

export const ADMIN_REFUND_INCLUDE = {
  merchant: { select: { id: true, legalName: true } },
  account: { select: { id: true, name: true } },
  vendor: { select: { id: true, name: true } },
} as const;
export type AdminRefundRow = Prisma.RefundGetPayload<{ include: typeof ADMIN_REFUND_INCLUDE }>;

/** Public refund object. Vendor details stay internal. */
export function toRefundView(r: RefundRow): RefundView {
  return {
    id: r.id,
    object: 'refund',
    accountId: r.accountId,
    mode: r.mode,
    paymentId: r.paymentId,
    amount: Number(r.amount),
    currency: r.currency as Currency,
    status: r.status,
    reason: r.reason as RefundReason,
    note: r.note,
    metadata: r.metadata as Record<string, string>,
    failure: r.failureCode ? { code: r.failureCode, message: r.failureMessage ?? '' } : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** `names`: who asked for each refund (staff name by admin id, key label by API key id). */
export function toAdminRefundView(r: AdminRefundRow, names: Map<string, string>): AdminRefundView {
  return {
    ...toRefundView(r),
    merchant: r.merchant,
    account: r.account,
    vendor: r.vendor,
    vendorReference: r.vendorReference,
    initiatedBy: r.createdByAdminId
      ? { type: 'admin', name: names.get(r.createdByAdminId) ?? 'Payvo support' }
      : { type: 'merchant', name: (r.createdByKeyId && names.get(r.createdByKeyId)) || 'Merchant API' },
    settlementId: r.settlementId,
  };
}

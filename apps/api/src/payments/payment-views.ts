import type { Prisma } from '@payvo/db';
import type {
  AdminPaymentDetail,
  AdminPaymentView,
  Country,
  Currency,
  PaymentMethod,
  PaymentRiskView,
  PaymentView,
  VendorAdapterId,
} from '@payvo/schemas';

export const ADMIN_INCLUDE = {
  merchant: { select: { id: true, legalName: true } },
  account: { select: { id: true, name: true } },
  vendor: { select: { id: true, name: true, adapter: true } },
} as const;
export type PaymentRow = Prisma.PaymentGetPayload<{ include: { vendor: { select: { adapter: true } } } }>;
export type AdminPaymentRow = Prisma.PaymentGetPayload<{ include: typeof ADMIN_INCLUDE }>;
type AttemptRow = Prisma.PaymentAttemptGetPayload<object>;

/** Public payment object. Vendor costs, credentials and client secrets never appear here. */
export function toPaymentView(p: PaymentRow): PaymentView {
  return {
    id: p.id,
    object: 'payment',
    mode: p.mode,
    accountId: p.accountId,
    amount: Number(p.amount),
    currency: p.currency as Currency,
    country: p.country as Country,
    method: p.method as PaymentMethod,
    status: p.status,
    reference: p.reference,
    description: p.description,
    customerEmail: p.customerEmail,
    returnUrl: p.returnUrl,
    metadata: p.metadata as Record<string, string>,
    processor: (p.vendor?.adapter as VendorAdapterId | undefined) ?? null,
    failure: p.failureCode ? { code: p.failureCode, message: p.failureMessage ?? '' } : null,
    checkoutSessionId: p.checkoutSessionId,
    mandateId: p.mandateId,
    amountRefunded: Number(p.amountRefunded),
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export function toAdminPaymentView(p: AdminPaymentRow): AdminPaymentView {
  return {
    ...toPaymentView(p),
    merchant: p.merchant,
    account: p.account,
    vendor: p.vendor ? { id: p.vendor.id, name: p.vendor.name } : null,
    vendorReference: p.vendorReference,
    vendorFee:
      p.vendorFee !== null
        ? {
            amount: Number(p.vendorFee),
            currency: p.vendorFeeCurrency as Currency,
            rate: p.vendorFeeRate!.toFixed(4),
            fixed: Number(p.vendorFeeFixed),
            fixedCurrency: p.vendorFeeFixedCurrency as Currency,
          }
        : null,
    risk: riskView(p),
    settlementId: p.settlementId,
  };
}

function riskView(p: PaymentRow): PaymentRiskView | null {
  if (p.riskScore === null || !p.riskAction) return null;
  return {
    score: p.riskScore,
    action: p.riskAction,
    rules: p.riskRuleIds.map((id, i) => ({ id, name: p.riskRuleNames[i] ?? id })),
    newCustomer: p.riskNewCustomer,
    review: p.reviewStatus
      ? { status: p.reviewStatus, by: p.reviewedByName, at: p.reviewedAt?.toISOString() ?? null, note: p.reviewNote }
      : null,
    approvedBy: p.reviewByMerchant ? 'merchant' : 'payvo',
  };
}

export function toAdminPaymentDetail(p: AdminPaymentRow, attempts: AttemptRow[], vendorNames: Map<string, string>): AdminPaymentDetail {
  return {
    ...toAdminPaymentView(p),
    attempts: attempts.map((a) => ({
      vendorName: vendorNames.get(a.vendorId) ?? a.vendorId,
      outcome: a.outcome,
      error: a.error,
      httpStatus: a.httpStatus,
      latencyMs: a.latencyMs,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

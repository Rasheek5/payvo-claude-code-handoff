import type { Prisma } from '@payvo/db';
import type { Currency, SettlementEventData, SettlementView } from '@payvo/schemas';
import { isoDay } from '../common/dates.js';

export const SETTLEMENT_INCLUDE = {
  merchant: { select: { id: true, legalName: true } },
  account: { select: { id: true, name: true } },
  payoutProvider: { select: { id: true, name: true } },
} as const;
export type SettlementRow = Prisma.SettlementGetPayload<{ include: typeof SETTLEMENT_INCLUDE }>;

/** SecretBox context for the bank account copied onto a settlement. */
export const bankContext = (settlementId: string) => `Settlement:${settlementId}:bank`;

export function toSettlementView(s: SettlementRow): SettlementView {
  return {
    id: s.id,
    merchant: s.merchant,
    account: s.account,
    mode: s.mode,
    currency: s.currency as Currency,
    status: s.status,
    cutoffDate: isoDay(s.cutoffDate),
    gross: Number(s.gross),
    refunds: Number(s.refunds),
    fees: Number(s.fees),
    net: Number(s.net),
    paymentCount: s.paymentCount,
    refundCount: s.refundCount,
    bank: s.bankName && s.bankHolder && s.bankLast4 ? { bankName: s.bankName, holderName: s.bankHolder, last4: s.bankLast4 } : null,
    createdAt: s.createdAt.toISOString(),
    paidAt: s.paidAt?.toISOString() ?? null,
    paidReference: s.paidReference,
    failureReason: s.failureReason,
    payout: s.payoutProvider && s.sentAt ? { provider: s.payoutProvider, reference: s.payoutReference, sentAt: s.sentAt.toISOString() } : null,
  };
}

/** Merchant panel: the admin view without the payout provider (Payvo's own payout rails). */
export const withoutProvider = <T extends SettlementView>(v: T): T => ({ ...v, payout: null });

/** The settlement.paid webhook payload: the merchant's own figures, no bank, provider or staff details. */
export function merchantSettlementView(s: SettlementRow): SettlementEventData {
  const v = toSettlementView(s);
  return {
    id: v.id,
    object: 'settlement' as const,
    mode: v.mode,
    currency: v.currency,
    status: v.status,
    cutoffDate: v.cutoffDate,
    gross: v.gross,
    refunds: v.refunds,
    fees: v.fees,
    net: v.net,
    paymentCount: v.paymentCount,
    refundCount: v.refundCount,
    paidAt: v.paidAt,
    paidReference: v.paidReference,
  };
}

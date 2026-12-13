import type { Prisma } from '@payvo/db';
import type { Currency, SettlementView } from '@payvo/schemas';
import { isoDay } from '../common/dates.js';

export const SETTLEMENT_INCLUDE = {
  merchant: { select: { id: true, legalName: true } },
  account: { select: { id: true, name: true } },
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
  };
}

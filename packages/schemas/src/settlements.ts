import { z } from 'zod';
import type { Currency } from './money.js';
import type { PaymentMode } from './payments.js';

/**
 * Settlements (Phase 8). Owner decisions 2026-12-13: payments are collected on Payvo's vendor
 * accounts and Payvo pays each merchant's bank account daily, T+2, one settlement per
 * merchant, mode and currency. Net = payments − refunds − the vendor fee stored on each
 * payment (at cost, no markup). A day whose net is zero or negative is skipped and rolls into
 * the next. Finance either sends it through a payout provider (see payouts.ts) or transfers it
 * outside Payvo and marks it paid.
 */

/** A payment that succeeded on day D is paid out on day D + this (UTC days). */
export const SETTLEMENT_DELAY_DAYS = 2;

/** processing: sent through a payout provider, waiting for it to confirm. */
export const SETTLEMENT_STATUSES = ['pending', 'processing', 'paid', 'failed'] as const;
export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number];
export const settlementStatusSchema = z.enum(SETTLEMENT_STATUSES);

const isoDate = z.iso.date('Use a date (YYYY-MM-DD)');

export const settlementListQuerySchema = z.object({
  status: settlementStatusSchema.optional(),
  merchantId: z.string().max(64).optional(),
  mode: z.enum(['test', 'live']).default('live'),
});
export type SettlementListQuery = z.infer<typeof settlementListQuerySchema>;

export const markSettlementPaidSchema = z
  .object({ reference: z.string().trim().min(2, 'Add the transfer reference').max(200), paidOn: isoDate })
  .strict();
export type MarkSettlementPaid = z.infer<typeof markSettlementPaidSchema>;

export const markSettlementFailedSchema = z.object({ reason: z.string().trim().min(5, 'Say why the transfer failed').max(500) }).strict();

export interface SettlementBankSummary {
  bankName: string;
  holderName: string;
  /** Last 4 characters of the account number. */
  last4: string;
}

/** Set once Finance sends the settlement through a payout provider. */
export interface SettlementPayout {
  provider: { id: string; name: string };
  /** The provider's payout id; null until it has accepted the transfer. */
  reference: string | null;
  sentAt: string;
}

export interface SettlementView {
  id: string;
  merchant: { id: string; legalName: string };
  /** One payout per merchant sub-account, mode and currency. */
  account: { id: string; name: string };
  mode: PaymentMode;
  currency: Currency;
  status: SettlementStatus;
  /** Payments that succeeded before this UTC day are included. */
  cutoffDate: string;
  gross: number;
  refunds: number;
  fees: number;
  net: number;
  paymentCount: number;
  refundCount: number;
  bank: SettlementBankSummary | null;
  createdAt: string;
  paidAt: string | null;
  paidReference: string | null;
  failureReason: string | null;
  payout: SettlementPayout | null;
}

/** `data` of the settlement.paid webhook: the payout as the merchant sees it (amounts in minor units). */
export type SettlementEventData = { object: 'settlement' } & Pick<
  SettlementView,
  'id' | 'mode' | 'currency' | 'status' | 'cutoffDate' | 'gross' | 'refunds' | 'fees' | 'net' | 'paymentCount' | 'refundCount' | 'paidAt' | 'paidReference'
>;

export interface SettlementList {
  stats: { pendingCount: number; pending: { currency: Currency; net: number }[]; processingCount: number; paid30dCount: number; failedCount: number };
  data: SettlementView[];
}

export interface SettlementLine {
  type: 'payment' | 'refund';
  id: string;
  paymentId: string;
  reference: string;
  amount: number;
  fee: number;
  date: string;
}

export interface SettlementDetail extends SettlementView {
  lines: SettlementLine[];
}

/** Full transfer details for Finance (GET …/bank-details, audited). */
export interface SettlementBankDetails {
  bankName: string;
  holderName: string;
  accountNumber: string;
  swift: string;
  branchCode: string | null;
  iban: string | null;
  currency: Currency;
}

import { z } from 'zod';
import { emailSchema } from './auth.js';
import { type Country, metadataSchema } from './common.js';
import { currencySchema, type Currency } from './money.js';
import { MANDATE_METHODS, type MandateMethod, type PaymentMode } from './payments.js';

/**
 * Direct debit mandates (Phase 8): eGIRO (Singapore) and NACH (India). The merchant creates a
 * mandate, sends the customer to Payvo's hosted authorisation page (pay.payvo.io/m/…) to
 * approve it with their bank, then charges it with POST /v1/payments {method, mandateId}.
 * Owner decision 2026-12-13: built end to end on the test processor; real eGIRO/NACH vendors
 * plug into the same adapter methods once contracted.
 */

export const MANDATE_STATUSES = ['pending', 'active', 'failed', 'canceled', 'expired'] as const;
export type MandateStatus = (typeof MANDATE_STATUSES)[number];
export const mandateStatusSchema = z.enum(MANDATE_STATUSES);
export const FINAL_MANDATE_STATUSES: readonly MandateStatus[] = ['failed', 'canceled', 'expired'];

export const MANDATE_FREQUENCIES = ['as_presented', 'weekly', 'monthly', 'yearly'] as const;
export type MandateFrequency = (typeof MANDATE_FREQUENCIES)[number];
export const MANDATE_FREQUENCY_LABELS: Record<MandateFrequency, string> = {
  as_presented: 'As presented',
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
};

/** Where each mandate scheme works. */
export const MANDATE_COUNTRY: Record<MandateMethod, Country> = { egiro: 'SG', nach: 'IN' };
export const MANDATE_CURRENCY: Record<MandateMethod, Currency> = { egiro: 'SGD', nach: 'INR' };

/** Banks the customer can authorise with (hosted page). */
export const MANDATE_BANKS: Record<MandateMethod, { id: string; name: string }[]> = {
  egiro: [
    { id: 'dbs', name: 'DBS Bank' },
    { id: 'ocbc', name: 'OCBC Bank' },
    { id: 'uob', name: 'UOB' },
    { id: 'standard_chartered_sg', name: 'Standard Chartered' },
  ],
  nach: [
    { id: 'hdfc', name: 'HDFC Bank' },
    { id: 'icici', name: 'ICICI Bank' },
    { id: 'sbi', name: 'State Bank of India' },
    { id: 'axis', name: 'Axis Bank' },
    { id: 'kotak', name: 'Kotak Mahindra Bank' },
  ],
};

/** How long a new mandate waits for the customer before it fails. */
export const MANDATE_AUTHORISATION_DAYS = 7;
/** Longest validity a merchant can ask for. */
export const MANDATE_MAX_YEARS = 10;

const isoDate = z.iso.date('Use a date (YYYY-MM-DD)');

/** POST /v1/mandates (header `Idempotency-Key` required). */
export const createMandateSchema = z
  .object({
    method: z.enum(MANDATE_METHODS).describe('`egiro` (Singapore, SGD) or `nach` (India, INR).'),
    currency: currencySchema.describe('SGD for eGIRO, INR for NACH.'),
    maxAmount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).describe('The largest single charge, in minor units.'),
    frequency: z.enum(MANDATE_FREQUENCIES).default('as_presented').describe('How often you will charge, as shown to the customer and their bank.'),
    reference: z.string().trim().min(1).max(100).describe('Your reference, e.g. a subscription id.'),
    description: z.string().trim().max(500).optional().describe('Shown to the customer when they authorise.'),
    customerEmail: emailSchema.describe("The customer's email. Stored encrypted."),
    customerName: z.string().trim().min(1).max(200).optional().describe("The account holder's name. Stored encrypted."),
    validUntil: isoDate.optional().describe(`Last day charges are allowed (YYYY-MM-DD, UTC). Default: up to ${MANDATE_MAX_YEARS} years.`),
    returnUrl: z.url({ protocol: /^https?$/ }).max(2000).optional().describe('Where the authorisation page sends the customer when they are done.'),
    metadata: metadataSchema.optional(),
  })
  .strict()
  .refine((m) => MANDATE_CURRENCY[m.method] === m.currency, { message: 'eGIRO mandates are in SGD and NACH mandates in INR', path: ['currency'] });
export type CreateMandate = z.input<typeof createMandateSchema>;

export const mandateListQuerySchema = z.object({
  status: mandateStatusSchema.optional().describe('Only mandates with this status.'),
  limit: z.coerce.number().int().min(1).max(100).default(25).describe('How many to return (1 to 100).'),
  startingAfter: z.string().max(64).optional().describe('A mandate id: return the mandates created before it (pagination).'),
});
export type MandateListQuery = z.infer<typeof mandateListQuerySchema>;

/** Public mandate object (merchant API). */
export interface MandateView {
  id: string;
  object: 'mandate';
  mode: PaymentMode;
  /** The merchant sub-account it belongs to (`acc_…`). */
  accountId: string;
  method: MandateMethod;
  status: MandateStatus;
  currency: Currency;
  maxAmount: number;
  frequency: MandateFrequency;
  reference: string;
  description: string | null;
  /** Null once the customer's data was erased (ended mandates only). */
  customerEmail: string | null;
  customerName: string | null;
  validUntil: string | null;
  /** Send the customer here to authorise the mandate. */
  url: string;
  returnUrl: string | null;
  metadata: Record<string, string>;
  processor: string | null;
  failure: { code: string; message: string } | null;
  createdAt: string;
  activatedAt: string | null;
  canceledAt: string | null;
}

export interface MandateList {
  object: 'list';
  data: MandateView[];
  hasMore: boolean;
}

export const adminMandateQuerySchema = z.object({
  status: mandateStatusSchema.optional(),
  method: z.enum(MANDATE_METHODS).optional(),
  merchantId: z.string().max(64).optional(),
  mode: z.enum(['test', 'live']).optional(),
});
export type AdminMandateQuery = z.infer<typeof adminMandateQuerySchema>;

export interface AdminMandateView extends MandateView {
  merchant: { id: string; legalName: string };
  account: { id: string; name: string };
  vendor: { id: string; name: string } | null;
  vendorReference: string | null;
  bank: string | null;
  charges: { count: number; succeededAmount: number; lastChargedAt: string | null };
}

export interface AdminMandateList {
  stats: { active: number; pending: number; chargesThisMonth: number; failedThisMonth: number };
  data: AdminMandateView[];
}

export const cancelMandateSchema = z.object({ reason: z.string().trim().max(500).optional().describe('Why it was cancelled, for your records.') }).strict();

// ── hosted authorisation page ──

export interface PublicMandateView {
  id: string;
  mode: PaymentMode;
  status: MandateStatus;
  merchant: { name: string };
  method: MandateMethod;
  currency: Currency;
  maxAmount: number;
  frequency: MandateFrequency;
  reference: string;
  description: string | null;
  validUntil: string | null;
  /** Banks the customer can choose from; empty once the mandate is no longer pending. */
  banks: { id: string; name: string }[];
  /** Name of the bank the customer chose; null until they choose one. */
  bank: string | null;
  returnUrl: string | null;
  failure: { code: string; message: string } | null;
}

export const authoriseMandateSchema = z.object({ bank: z.string().min(1).max(40) }).strict();

/** What the page does next: go to the bank, or (test processor) show approve / decline buttons. */
export type MandateAction = { type: 'redirect'; url: string } | { type: 'simulator' };

export interface AuthoriseMandateResult {
  mandate: PublicMandateView;
  action: MandateAction | null;
}

export const simulateMandateSchema = z.object({ outcome: z.enum(['approve', 'decline']) }).strict();

import { z } from 'zod';
import { emailSchema } from './auth.js';
import { CHECKOUT_BANKS, type CheckoutAction } from './checkout.js';
import { countrySchema, type Country, metadataSchema } from './common.js';
import { currencySchema, type Currency } from './money.js';
import { isMethodInCountry, paymentMethodSchema, type PaymentMethod } from './payment-methods.js';
import type { CredentialType } from './vendors.js';

/** Test keys route to vendors' test credentials; live keys move real money. */
export const paymentModeSchema = z.enum(['test', 'live']);
export type PaymentMode = z.infer<typeof paymentModeSchema>;

/** Vendor credential types a payment in each mode may use, in order of preference. */
export const CREDENTIAL_TYPES_FOR_MODE: Record<PaymentMode, readonly CredentialType[]> = {
  live: ['live'],
  test: ['test', 'sandbox'],
};

/**
 * created: stored, vendor not yet chosen · in_review: held by a risk rule until staff approve
 * or decline it (not sent to a vendor yet) · pending: waiting for the customer at the vendor ·
 * processing: vendor is settling it · succeeded / failed / canceled: final.
 */
export const PAYMENT_STATUSES = ['created', 'in_review', 'pending', 'processing', 'succeeded', 'failed', 'canceled'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export const paymentStatusSchema = z.enum(PAYMENT_STATUSES);
export const FINAL_PAYMENT_STATUSES: readonly PaymentStatus[] = ['succeeded', 'failed', 'canceled'];

/** Allowed status changes. Anything else (e.g. succeeded → pending from a late webhook) is ignored. */
export const PAYMENT_TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  created: ['in_review', 'pending', 'processing', 'succeeded', 'failed'],
  // Approved: routed like a new payment. Declined: failed.
  in_review: ['pending', 'processing', 'succeeded', 'failed'],
  pending: ['processing', 'succeeded', 'failed', 'canceled'],
  processing: ['succeeded', 'failed'],
  succeeded: [],
  failed: [],
  canceled: [],
};
export const canTransition = (from: PaymentStatus, to: PaymentStatus) => PAYMENT_TRANSITIONS[from].includes(to);

/** Recurring methods are charged against an active mandate (`mandateId`); other methods never take one. */
export const MANDATE_METHODS = ['egiro', 'nach'] as const satisfies readonly PaymentMethod[];
export type MandateMethod = (typeof MANDATE_METHODS)[number];
export const isMandateMethod = (m: PaymentMethod): m is MandateMethod => (MANDATE_METHODS as readonly string[]).includes(m);

const bankOptions = (m: PaymentMethod): readonly { id: string }[] => (m in CHECKOUT_BANKS ? CHECKOUT_BANKS[m as keyof typeof CHECKOUT_BANKS] : []);
const bankRequired = (m: PaymentMethod) => bankOptions(m).length > 0;

/** POST /v1/payments. `amount` is in minor units (e.g. 1050 = SGD 10.50). */
export const createPaymentSchema = z
  .object({
    amount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).describe('Amount in minor units, e.g. 1050 for SGD 10.50 (VND has no minor unit).'),
    currency: currencySchema.describe('Three-letter currency code.'),
    country: countrySchema.describe("The customer's country: decides which methods and vendors can be used."),
    method: paymentMethodSchema.describe('Payment method; it must be offered in `country`.'),
    reference: z.string().trim().min(1).max(100).describe('Your reference, e.g. an order number. Shown to staff and in reports.'),
    description: z.string().trim().max(500).optional().describe('What the customer is paying for.'),
    customerEmail: emailSchema.optional().describe("The customer's email. Stored encrypted."),
    returnUrl: z.url({ protocol: /^https?$/ }).max(2000).optional().describe('Where to send the customer after a redirect method (e.g. a bank page).'),
    metadata: metadataSchema.optional(),
    bank: z
      .string()
      .max(40)
      .optional()
      .describe("The customer's bank, for `fpx` and `netbanking` (required for those, not allowed for others). One of Payvo's bank ids, e.g. `maybank`, `hdfc`."),
    /** Charge an active eGIRO / NACH mandate (method must be the mandate's). */
    mandateId: z.string().max(64).optional().describe('Charge an active eGIRO or NACH mandate. Required for those methods, not allowed for others.'),
  })
  .strict()
  .refine((p) => isMethodInCountry(p.country, p.method), { message: 'Method is not available in this country', path: ['method'] })
  .refine((p) => isMandateMethod(p.method) === (p.mandateId !== undefined), {
    message: 'eGIRO and NACH payments need a mandateId; other methods take none',
    path: ['mandateId'],
  })
  .refine((p) => (p.bank === undefined ? !bankRequired(p.method) : bankOptions(p.method).some((b) => b.id === p.bank)), {
    message: 'fpx and netbanking payments need a supported bank; other methods take none',
    path: ['bank'],
  })
  .refine((p) => !bankRequired(p.method) || p.returnUrl !== undefined, {
    message: 'Bank payments need a returnUrl: the bank sends the customer back there',
    path: ['returnUrl'],
  });
export type CreatePayment = z.input<typeof createPaymentSchema>;

/** Header `Idempotency-Key`, required on POST /v1/payments. */
export const idempotencyKeySchema = z.string().trim().min(1).max(255);

export const paymentListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25).describe('How many to return (1 to 100).'),
  /** Return payments created before this payment id (newest first). */
  startingAfter: z.string().max(64).optional().describe('A payment id: return the payments created before it (pagination).'),
  status: paymentStatusSchema.optional().describe('Only payments with this status.'),
});
export type PaymentListQuery = z.infer<typeof paymentListQuerySchema>;

/** Public payment object (merchant API). Vendor costs are internal and never included. */
export interface PaymentView {
  id: string;
  object: 'payment';
  mode: PaymentMode;
  /** The merchant sub-account it belongs to (`acc_…`). */
  accountId: string;
  amount: number;
  currency: Currency;
  country: Country;
  method: PaymentMethod;
  status: PaymentStatus;
  reference: string;
  description: string | null;
  customerEmail: string | null;
  returnUrl: string | null;
  metadata: Record<string, string>;
  /** Processor that handled it, e.g. "stripe". Null until routed. */
  processor: string | null;
  failure: { code: string; message: string } | null;
  /** Set when the payment was made in a hosted checkout session. */
  checkoutSessionId: string | null;
  /** Set for eGIRO / NACH charges. */
  mandateId: string | null;
  /** Minor units refunded so far (pending and succeeded refunds). */
  amountRefunded: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * What the customer must do to complete a payment, for merchants building their own payment page.
 * The same steps hosted checkout takes: card fields (Stripe), Razorpay Checkout, a QR to show, a
 * bank to send the customer to, or (test mode) a simulated outcome.
 */
export type PaymentNextAction = CheckoutAction;

/** POST /v1/payments and GET /v1/payments/:id. */
export interface PaymentWithAction extends PaymentView {
  /** Set while the payment waits for the customer (`pending`) and they must act; null otherwise. */
  nextAction: PaymentNextAction | null;
}

export interface PaymentList {
  object: 'list';
  data: PaymentView[];
  hasMore: boolean;
}

export type PaymentAttemptOutcome = 'created' | 'retryable_error' | 'rejected';

export const adminPaymentQuerySchema = z.object({
  merchantId: z.string().max(64).optional(),
  accountId: z.string().max(64).optional(),
  mode: paymentModeSchema.optional(),
  status: paymentStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(64).optional(),
});
export type AdminPaymentQuery = z.infer<typeof adminPaymentQuerySchema>;

export interface VendorFeeSnapshotView {
  /** Minor units in `currency` (the payment currency). */
  amount: number;
  currency: Currency;
  /** Percent, e.g. "2.9000". */
  rate: string;
  fixed: number;
  fixedCurrency: Currency;
}

/** Admin view: adds the merchant, the vendor and the fee captured at processing time. */
export interface AdminPaymentView extends PaymentView {
  merchant: { id: string; legalName: string };
  account: { id: string; name: string };
  vendor: { id: string; name: string } | null;
  vendorReference: string | null;
  vendorFee: VendorFeeSnapshotView | null;
  /** Risk rules that matched when the payment was created; null when none did. */
  risk: PaymentRiskView | null;
  settlementId: string | null;
}

export type RiskReviewStatus = 'pending' | 'approved' | 'declined';

export interface PaymentRiskView {
  /** 0–100: the matched rules' scores added up. */
  score: number;
  action: 'review' | 'block';
  rules: { id: string; name: string }[];
  /** No earlier successful payment from this customer email at this merchant. */
  newCustomer: boolean;
  review: { status: RiskReviewStatus; by: string | null; at: string | null; note: string | null } | null;
  /** Who may approve a held payment: Payvo, or the merchant when only its own rules held it. */
  approvedBy: 'payvo' | 'merchant';
}

export interface AdminPaymentDetail extends AdminPaymentView {
  attempts: { vendorName: string; outcome: PaymentAttemptOutcome; error: string | null; httpStatus: number | null; latencyMs: number | null; createdAt: string }[];
}

export interface AdminPaymentPage {
  data: AdminPaymentView[];
  nextCursor: string | null;
}

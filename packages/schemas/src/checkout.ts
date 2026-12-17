import { z } from 'zod';
import { emailSchema } from './auth.js';
import { countrySchema, type Country, metadataSchema } from './common.js';
import { currencySchema, type Currency } from './money.js';
import { COUNTRY_METHODS, paymentMethodSchema, type PaymentMethod } from './payment-methods.js';
import type { PaymentMode, PaymentStatus } from './payments.js';

/** Methods hosted checkout can take today. Mandates (eGIRO, NACH) arrive with Phase 8. */
export const CHECKOUT_METHODS = ['cards', 'paynow', 'upi', 'fpx', 'netbanking'] as const satisfies readonly PaymentMethod[];
export type CheckoutMethod = (typeof CHECKOUT_METHODS)[number];
export const checkoutMethodSchema = z.enum(CHECKOUT_METHODS);

export const CHECKOUT_TTL_MINUTES = { min: 5, default: 30, max: 24 * 60 } as const;

const httpUrl = z.url({ protocol: /^https?$/ }).max(2000);

/** POST /v1/checkout/sessions. `amount` in minor units. `methods` limits what the customer sees. */
export const createCheckoutSessionSchema = z
  .object({
    amount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).describe('Amount in minor units, e.g. 4590 for SGD 45.90.'),
    currency: currencySchema.describe('Three-letter currency code.'),
    country: countrySchema.describe("The customer's country: decides which methods the page offers."),
    reference: z.string().trim().min(1).max(100).describe('Your reference, e.g. an order number.'),
    description: z.string().trim().max(500).optional().describe('Shown to the customer on the checkout page.'),
    customerEmail: emailSchema.optional().describe("The customer's email, if you know it. Stored encrypted."),
    successUrl: httpUrl.describe('Where the customer goes after paying.'),
    cancelUrl: httpUrl.describe('Where the customer goes if they cancel.'),
    methods: z.array(checkoutMethodSchema).min(1).optional().describe('Limit the methods shown. Default: every method available in the country.'),
    expiresInMinutes: z
      .number()
      .int()
      .min(CHECKOUT_TTL_MINUTES.min)
      .max(CHECKOUT_TTL_MINUTES.max)
      .default(CHECKOUT_TTL_MINUTES.default)
      .describe(`How long the page can be used, in minutes (${CHECKOUT_TTL_MINUTES.min} to ${CHECKOUT_TTL_MINUTES.max}).`),
    metadata: metadataSchema.optional(),
  })
  .strict()
  .refine((s) => !s.methods || s.methods.every((m) => COUNTRY_METHODS[s.country].includes(m)), {
    message: 'Every method must be offered in the country',
    path: ['methods'],
  });
export type CreateCheckoutSession = z.input<typeof createCheckoutSessionSchema>;

export type CheckoutSessionStatus = 'open' | 'complete' | 'expired';

/** Merchant-facing session object (POST/GET /v1/checkout/sessions, checkout.session.* webhooks). */
export interface CheckoutSessionView {
  id: string;
  object: 'checkout_session';
  mode: PaymentMode;
  /** The merchant sub-account it belongs to (`acc_…`). */
  accountId: string;
  status: CheckoutSessionStatus;
  /** Send the customer here. */
  url: string;
  amount: number;
  currency: Currency;
  country: Country;
  reference: string;
  description: string | null;
  customerEmail: string | null;
  methods: CheckoutMethod[] | null;
  successUrl: string;
  cancelUrl: string;
  metadata: Record<string, string>;
  /** The payment that completed the session. */
  paymentId: string | null;
  expiresAt: string;
  completedAt: string | null;
  createdAt: string;
}

// ── Public checkout API (pay.payvo.io). The unguessable session id is the only credential. ──

/** Banks for redirect methods. Ids are Payvo's; adapters map them to vendor codes. */
export const CHECKOUT_BANKS = {
  fpx: [
    { id: 'maybank', name: 'Maybank2u' },
    { id: 'cimb', name: 'CIMB Clicks' },
    { id: 'public_bank', name: 'Public Bank' },
    { id: 'rhb', name: 'RHB Now' },
    { id: 'hong_leong', name: 'Hong Leong Connect' },
    { id: 'ambank', name: 'AmOnline' },
    { id: 'bank_islam', name: 'Bank Islam' },
    { id: 'affin', name: 'Affin Bank' },
    { id: 'alliance', name: 'Alliance Bank' },
    { id: 'bsn', name: 'BSN' },
    { id: 'hsbc_my', name: 'HSBC Malaysia' },
    { id: 'ocbc_my', name: 'OCBC Malaysia' },
    { id: 'uob_my', name: 'UOB Malaysia' },
    { id: 'standard_chartered_my', name: 'Standard Chartered' },
  ],
  netbanking: [
    { id: 'hdfc', name: 'HDFC Bank' },
    { id: 'icici', name: 'ICICI Bank' },
    { id: 'sbi', name: 'State Bank of India' },
    { id: 'axis', name: 'Axis Bank' },
    { id: 'kotak', name: 'Kotak Mahindra Bank' },
    { id: 'yes', name: 'Yes Bank' },
    { id: 'pnb', name: 'Punjab National Bank' },
    { id: 'bob', name: 'Bank of Baroda' },
    { id: 'canara', name: 'Canara Bank' },
    { id: 'idfc', name: 'IDFC FIRST Bank' },
  ],
} as const satisfies Partial<Record<CheckoutMethod, readonly { id: string; name: string }[]>>;
export type BankMethod = keyof typeof CHECKOUT_BANKS;
export const isBankMethod = (m: CheckoutMethod): m is BankMethod => m in CHECKOUT_BANKS;

/** What the hosted page shows. No merchant secrets, no vendor ids. */
export interface PublicCheckoutView {
  id: string;
  mode: PaymentMode;
  status: CheckoutSessionStatus;
  merchant: { name: string; website: string | null; logoUrl: string | null };
  amount: number;
  currency: Currency;
  country: Country;
  reference: string;
  description: string | null;
  /** Methods the customer can use right now (allowed, offered and routable). */
  methods: CheckoutMethod[];
  expiresAt: string;
  successUrl: string;
  cancelUrl: string;
  /** The payment that completed the session, otherwise the most recent attempt. */
  payment: { id: string; method: CheckoutMethod; status: PaymentStatus; failure: { code: string; message: string } | null; createdAt: string } | null;
}

export const startCheckoutPaymentSchema = z
  .object({
    method: checkoutMethodSchema,
    bank: z.string().max(40).optional(),
    /** Client-generated per attempt; repeating it returns the same payment (refresh/double-click safe). */
    attemptKey: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  })
  .strict();
export type StartCheckoutPayment = z.infer<typeof startCheckoutPaymentSchema>;

/** How the browser completes the payment with the processor that accepted it. */
export type CheckoutAction =
  /** Payvo test processor: the page asks Payvo to simulate the outcome. */
  | { type: 'simulator' }
  /** Stripe Elements card fields + confirmCardPayment (Stripe runs 3-D Secure). */
  | { type: 'stripe_card'; publishableKey: string; clientSecret: string }
  /** Show a QR (PayNow) and wait. */
  | { type: 'qr'; imageUrl: string; data: string | null }
  /** Send the customer to their bank (FPX). They come back to `returnUrl`. */
  | { type: 'redirect'; url: string }
  /** Razorpay Checkout (UPI, cards, net banking) opened for this order; `bank` is Razorpay's bank code. */
  | { type: 'razorpay'; keyId: string; orderId: string; method: CheckoutMethod; bank: string | null };

export interface StartCheckoutPaymentResult {
  session: PublicCheckoutView;
  /** Null when the payment already failed at the processor (see session.payment.failure). */
  action: CheckoutAction | null;
}

/** Test processor outcomes. `requires_action` is not an outcome: 3-D Secure is simulated in the page. */
export const simulateOutcomeSchema = z
  .object({
    outcome: z.enum(['succeed', 'fail']).describe('What the customer did: paid (`succeed`) or not (`fail`).'),
    failureCode: z
      .enum(['card_declined', 'insufficient_funds', 'upi_declined', 'bank_declined'])
      .optional()
      .describe('For `fail`: the decline to simulate. Default `card_declined`.'),
  })
  .strict();
export type SimulateOutcome = z.infer<typeof simulateOutcomeSchema>;

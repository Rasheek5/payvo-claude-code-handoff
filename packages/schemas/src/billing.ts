import { z } from 'zod';
import type { Country } from './common.js';
import { CURRENCIES, currencySchema, formatAmount, type Currency } from './money.js';

/**
 * Plans, subscriptions and invoices (Phase 7). Owner decisions 2026-12-13: plans are priced
 * and billed in the merchant's local currency; Payvo issues an invoice per period with a pay
 * link (hosted checkout) or bank transfer; unpaid invoices get reminders, then the
 * subscription is flagged Past Due for admins. Amounts are integer minor units.
 */

export const BILLING_CYCLES = ['monthly', 'annual'] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];
export const billingCycleSchema = z.enum(BILLING_CYCLES);
export const BILLING_CYCLE_LABELS: Record<BillingCycle, string> = { monthly: 'Monthly', annual: 'Annual' };

/** Days after issue an invoice is due. */
export const PAYMENT_TERMS_DAYS = 7;
/** Reminder emails go out this many days after the due date. */
export const REMINDER_DAYS_OVERDUE = [3, 7] as const;
/** After this many days overdue the subscription is flagged Past Due (no automatic suspension). */
export const PAST_DUE_AFTER_DAYS = 14;

// ── plans ──

/** Standard plan ids are words ("growth"); custom plans get `plan_…`. "custom" is the onboarding "Let's talk" choice. */
export const planIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{1,39}$/, 'Invalid plan');
export const CUSTOM_PLAN_CHOICE = 'custom';

export interface PlanFeature {
  text: string;
  included: boolean;
}
export const planFeatureSchema = z.object({ text: z.string().trim().min(1).max(80), included: z.boolean() }).strict();

export interface PlanAmounts {
  monthly: number;
  annual: number;
}
const amount = z.number().int().min(0).max(1e13);
export const planPriceSchema = z.object({ currency: currencySchema, monthly: amount, annual: amount }).strict();

export const planInputSchema = z
  .object({
    name: z.string().trim().min(2).max(40),
    features: z.array(planFeatureSchema).max(20).default([]),
    monthlyTransactionLimit: z.number().int().positive().max(1e9).nullable().default(null),
    prices: z
      .array(planPriceSchema)
      .max(CURRENCIES.length)
      .refine((ps) => new Set(ps.map((p) => p.currency)).size === ps.length, 'One price per currency'),
    active: z.boolean().default(true),
  })
  .strict();
export type PlanInput = z.input<typeof planInputSchema>;

export interface PlanView {
  id: string;
  name: string;
  custom: boolean;
  popular: boolean;
  active: boolean;
  features: PlanFeature[];
  monthlyTransactionLimit: number | null;
  prices: Partial<Record<Currency, PlanAmounts>>;
  /** Active and past-due subscriptions on this plan. */
  subscribers: number;
}

/** A plan as offered to one merchant during onboarding, priced in their currency. */
export interface PlanOffer extends PlanAmounts {
  id: string;
  name: string;
  popular: boolean;
  features: PlanFeature[];
  currency: Currency;
}

// ── subscriptions ──

export const SUBSCRIPTION_STATUSES = ['active', 'past_due', 'canceled'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];
export const SUBSCRIPTION_STATUS_LABELS: Record<SubscriptionStatus, string> = { active: 'Active', past_due: 'Past Due', canceled: 'Canceled' };

const isoDate = z.iso.date('Use a date (YYYY-MM-DD)');

export const createSubscriptionSchema = z.object({ merchantId: z.string().min(1).max(40), planId: planIdSchema, cycle: billingCycleSchema, startDate: isoDate }).strict();
export type CreateSubscription = z.infer<typeof createSubscriptionSchema>;

/**
 * Plan and cycle changes apply from the next period (no proration). The start date can change
 * only before the first invoice. Admins set `active` or `canceled`; Past Due is set by billing.
 */
export const updateSubscriptionSchema = z
  .object({ planId: planIdSchema, cycle: billingCycleSchema, startDate: isoDate, status: z.enum(['active', 'canceled']) })
  .partial()
  .strict()
  .refine((u) => Object.keys(u).length > 0, 'Nothing to change');
export type UpdateSubscription = z.infer<typeof updateSubscriptionSchema>;

export interface SubscriptionView {
  id: string;
  merchant: { id: string; legalName: string; country: Country };
  plan: { id: string; name: string; custom: boolean };
  cycle: BillingCycle;
  currency: Currency;
  /** Per period (month or year), snapshotted when the plan or cycle was set. */
  amount: number;
  status: SubscriptionStatus;
  startDate: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  nextBillingAt: string | null;
  pastDueAt: string | null;
  canceledAt: string | null;
  openInvoices: number;
  createdAt: string;
}

export interface MoneyTotal {
  currency: Currency;
  amount: number;
}

export interface SubscriptionStats {
  /** Monthly recurring revenue per currency (annual plans count as 1/12), most subscriptions first. */
  mrr: MoneyTotal[];
  active: number;
  newThisMonth: number;
  churnedThisMonth: number;
  renewalsThisWeek: number;
  pastDue: number;
}

export const subscriptionListQuerySchema = z.object({ status: z.enum(SUBSCRIPTION_STATUSES).optional() }).strict();
export type SubscriptionListQuery = z.infer<typeof subscriptionListQuerySchema>;

export interface SubscriptionList {
  stats: SubscriptionStats;
  data: SubscriptionView[];
}

/** Approved merchants without a subscription, for the "Add Subscription" picker. */
export interface BillableMerchant {
  id: string;
  legalName: string;
  country: Country;
  currency: Currency;
}

// ── invoices ──

export const INVOICE_STATUSES = ['open', 'paid', 'void'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
export const INVOICE_PAID_VIA = ['checkout', 'bank_transfer', 'other'] as const;
export type InvoicePaidVia = (typeof INVOICE_PAID_VIA)[number];
export const INVOICE_PAID_VIA_LABELS: Record<InvoicePaidVia, string> = { checkout: 'Online payment', bank_transfer: 'Bank transfer', other: 'Other' };

/** List filter. `overdue` = open and past its due date. */
export const INVOICE_FILTERS = ['open', 'overdue', 'paid', 'void'] as const;
export type InvoiceFilter = (typeof INVOICE_FILTERS)[number];
export const invoiceListQuerySchema = z.object({ status: z.enum(INVOICE_FILTERS).optional(), merchantId: z.string().max(40).optional() }).strict();
export type InvoiceListQuery = z.infer<typeof invoiceListQuerySchema>;

export interface InvoiceView {
  id: string;
  number: string;
  merchant: { id: string; legalName: string };
  subscriptionId: string;
  status: InvoiceStatus;
  overdue: boolean;
  currency: Currency;
  amount: number;
  description: string;
  periodStart: string;
  periodEnd: string;
  issuedAt: string;
  dueAt: string;
  paidAt: string | null;
  paidVia: InvoicePaidVia | null;
  paidReference: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  remindersSent: number;
  /** Hosted invoice page (pay.payvo.io/i/…). */
  url: string;
}

export const markInvoicePaidSchema = z
  .object({ via: z.enum(['bank_transfer', 'other']), reference: z.string().trim().min(2, 'Add the transfer reference').max(200), paidOn: isoDate })
  .strict();
export type MarkInvoicePaid = z.infer<typeof markInvoicePaidSchema>;

export const voidInvoiceSchema = z.object({ reason: z.string().trim().min(5, 'Explain why (at least 5 characters)').max(500) }).strict();
export type VoidInvoice = z.infer<typeof voidInvoiceSchema>;

/** The hosted invoice page (public: the unguessable invoice id is the credential). */
export interface PublicInvoiceView {
  id: string;
  number: string;
  status: InvoiceStatus;
  overdue: boolean;
  billedTo: { legalName: string; country: Country };
  description: string;
  periodStart: string;
  periodEnd: string;
  currency: Currency;
  amount: number;
  issuedAt: string;
  dueAt: string;
  paidAt: string | null;
  paidVia: InvoicePaidVia | null;
  /** Bank transfer instructions, when Payvo has configured them. */
  bankTransfer: string | null;
  /** Whether "Pay now" can start an online payment right now. */
  payOnline: boolean;
}

/** The merchant's own billing summary (merchant.payvo.io). */
export interface MerchantBilling {
  subscription: Pick<SubscriptionView, 'plan' | 'cycle' | 'currency' | 'amount' | 'status' | 'nextBillingAt' | 'currentPeriodEnd'> | null;
  invoices: Pick<InvoiceView, 'id' | 'number' | 'status' | 'overdue' | 'currency' | 'amount' | 'description' | 'issuedAt' | 'dueAt' | 'paidAt' | 'url'>[];
}

/** "INV-2026-000042": stable, sequential, year of issue. */
export const invoiceNumber = (seq: number, issuedAt: Date) => `INV-${issuedAt.getUTCFullYear()}-${String(seq).padStart(6, '0')}`;

/** Monthly-equivalent of a subscription amount, rounded to minor units. */
export const monthlyEquivalent = (amount: number, cycle: BillingCycle) => (cycle === 'annual' ? Math.round(amount / 12) : amount);

/** Plan price amount without a zero fraction: 39_900 SGD -> "399", 1_250 SGD -> "12.50". */
export const priceAmount = (minor: number, currency: Currency) => formatAmount(minor, currency).replace(/\.0+$/, '');

/** "SGD 399" */
export const formatPrice = (minor: number, currency: Currency) => `${currency} ${priceAmount(minor, currency)}`;

/** Months an annual price saves against twelve monthly payments, rounded (2 when annual = 10 x monthly). */
export const freeMonths = (p: PlanAmounts) => (p.monthly > 0 ? Math.max(0, Math.round(12 - p.annual / p.monthly)) : 0);

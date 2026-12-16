import { z } from 'zod';
import type { Country } from './common.js';
import { currencySchema, type Currency } from './money.js';
import type { PaymentMethod } from './payment-methods.js';
import type { PaymentMode } from './payments.js';

/**
 * Dashboard, Live Activity, Analytics and Reports (Phase 8). Amounts are never added across
 * currencies (Payvo has no FX source): money figures are for one chosen currency, and
 * cross-country comparisons use transaction counts. Times are UTC.
 */

const modeSchema = z.enum(['test', 'live']).default('live');

export const insightsQuerySchema = z.object({ mode: modeSchema, currency: currencySchema.optional() });
export type InsightsQuery = z.infer<typeof insightsQuerySchema>;

/** One of the figures compared with the previous period. */
export interface Compared {
  value: number;
  previous: number;
}

export interface VendorHealthRow {
  id: string;
  name: string;
  countries: Country[];
  status: 'live' | 'slow' | 'down' | 'unknown';
  /** Share of successful health checks in the last 24 hours, 0–100; null without checks. */
  uptime: number | null;
  latencyMs: number | null;
}

export interface CountryVolume {
  country: Country;
  currency: Currency;
  volume: number;
  count: number;
  /** Share of all transactions (by count), 0–100. */
  sharePct: number;
  /** Count change vs the previous period, percent; null without a previous figure. */
  changePct: number | null;
}

/** Succeeded volume per UTC day. */
export interface DailyVolume {
  date: string;
  amount: number;
  count: number;
}

export interface DashboardView {
  mode: PaymentMode;
  currency: Currency;
  /** Currencies with payments in the last 30 days, busiest first. */
  currencies: Currency[];
  merchants: { total: number; newThisMonth: number; newLastMonth: number };
  volumeToday: Compared;
  pendingConfirmations: { payments: number; applications: number; newLastHour: number };
  /** MRR in `currency` from subscriptions; null when no subscription bills in it. */
  mrr: number | null;
  volume7d: DailyVolume[];
  quick: {
    successRate: { value: number | null; previous: number | null };
    transactionsMtd: Compared;
    churnMtd: Compared;
    avgTransaction: { value: number | null; previous: number | null };
    renewalsThisWeek: number;
  };
  vendorHealth: VendorHealthRow[];
  topMerchants: { id: string; legalName: string; country: Country; currency: Currency; volume: number; count: number; changePct: number | null }[];
  byCountry: CountryVolume[];
}

/** Merchant panel → Dashboard: one merchant's day, month and money on its way to them. */
export interface MerchantDashboardView {
  mode: PaymentMode;
  currency: Currency;
  currencies: Currency[];
  volumeToday: Compared;
  volume7d: DailyVolume[];
  quick: {
    successRate: { value: number | null; previous: number | null };
    transactionsMtd: Compared;
    avgTransaction: { value: number | null; previous: number | null };
  };
  /** Payments held by risk rules, waiting for a decision. */
  heldForReview: number;
  pendingRefunds: number;
  activeMandates: number;
  /** Settlements not paid yet (to pay or sending), per currency, largest first. */
  payoutsOwed: { currency: Currency; net: number; count: number }[];
  lastPayout: { id: string; currency: Currency; net: number; paidAt: string } | null;
  byCountry: CountryVolume[];
}

// ── live activity ──

export const LIVE_FILTERS = ['all', 'succeeded', 'pending', 'failed', 'recurring'] as const;
export type LiveFilter = (typeof LIVE_FILTERS)[number];

export const liveQuerySchema = z.object({
  mode: modeSchema,
  filter: z.enum(LIVE_FILTERS).default('all'),
  country: z.enum(['SG', 'IN', 'MY', 'ID', 'TH', 'PH', 'VN']).optional(),
  /** ISO time: events strictly older than this (load more). */
  before: z.iso.datetime().optional(),
  /** ISO time: only events newer than this (live polling). */
  after: z.iso.datetime().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type LiveQuery = z.infer<typeof liveQuerySchema>;

export type LiveTone = 'success' | 'pending' | 'failed' | 'info';

export interface LiveEvent {
  /** Unique per event: `<object id>:<status>`. */
  key: string;
  kind: 'payment' | 'refund' | 'mandate';
  objectId: string;
  merchant: { id: string; legalName: string };
  title: string;
  customerEmail: string | null;
  processor: string | null;
  tone: LiveTone;
  label: string;
  method: PaymentMethod;
  country: Country;
  amount: number;
  currency: Currency;
  /** "/mo" for monthly mandates, "" otherwise. */
  amountSuffix: string;
  at: string;
}

export interface LiveFeed {
  stats: { eventsToday: Compared; succeeded: number; failed: number; processingNow: number };
  events: LiveEvent[];
  /** Pass as `before` to load older events; null at the end. */
  nextBefore: string | null;
}

export const REVENUE_GRANULARITIES = ['hourly', 'daily', 'weekly'] as const;
export type RevenueGranularity = (typeof REVENUE_GRANULARITIES)[number];
export const revenueQuerySchema = z.object({
  mode: modeSchema,
  currency: currencySchema.optional(),
  granularity: z.enum(REVENUE_GRANULARITIES).default('daily'),
});
export type RevenueQuery = z.infer<typeof revenueQuerySchema>;

/** Live Activity → Revenue & Costs (docs/03 item 5). Last 30 days unless stated. */
export interface RevenueView {
  mode: PaymentMode;
  currency: Currency;
  currencies: Currency[];
  byCurrency: { currency: Currency; volume: number; count: number; vendorFees: number; refunds: number }[];
  /** Hourly: last 24 h · daily: last 14 days · weekly: last 12 weeks (in `currency`). */
  series: { granularity: RevenueGranularity; points: { start: string; amount: number; count: number }[] };
  vendorHealth: VendorHealthRow[];
  /** Per vendor in `currency`: what merchants paid through it and what it charged (at cost). */
  byVendor: { vendorId: string; name: string; volume: number; count: number; vendorFees: number }[];
  /** Payvo's own revenue in the same 30 days: subscription invoices paid, in `currency`. */
  subscriptionRevenue: number;
  /** Stored per-transaction vendor fees, grouped (all currencies). */
  vendorCosts: { vendor: string; method: PaymentMethod; currency: Currency; count: number; volume: number; fees: number; effectiveRate: string }[];
}

// ── analytics ──

export const analyticsQuerySchema = z.object({
  mode: modeSchema,
  currency: currencySchema.optional(),
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM')
    .optional(),
});
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

export interface AnalyticsView {
  mode: PaymentMode;
  month: string;
  /** Selectable months, newest first (last 12). */
  months: string[];
  currency: Currency;
  currencies: Currency[];
  volume: Compared;
  transactions: Compared;
  avgTransaction: { value: number | null; previous: number | null };
  successRate: { value: number | null; previous: number | null };
  byCountry: CountryVolume[];
  byMethod: { method: PaymentMethod; count: number; sharePct: number }[];
}

// ── reports ──

export const REPORT_TYPES = ['payments', 'refunds', 'settlements', 'vendor_costs', 'invoices', 'mandates'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];
export const reportTypeSchema = z.enum(REPORT_TYPES);

export const REPORT_INFO: Record<ReportType, { title: string; description: string; icon: string }> = {
  payments: { title: 'Payments', description: 'Every payment created in the period, with status, processor and stored vendor fee.', icon: '◈' },
  refunds: { title: 'Refunds', description: 'Refunds created in the period and who asked for them.', icon: '↩' },
  settlements: { title: 'Settlements', description: 'Payouts to merchants: gross, refunds, vendor fees, net and payment status.', icon: '⇄' },
  vendor_costs: { title: 'Vendor processing costs', description: 'Succeeded payments with the fee each vendor charged, as stored at processing time.', icon: '⬡' },
  invoices: { title: 'Subscription invoices', description: "Payvo's invoices to merchants issued in the period.", icon: '↻' },
  mandates: { title: 'Mandates', description: 'eGIRO and NACH mandates created in the period.', icon: '▣' },
};

/** The same reports in the merchant panel, scoped to the merchant and worded for them. */
export const MERCHANT_REPORT_INFO: Record<ReportType, { title: string; description: string; icon: string }> = {
  ...REPORT_INFO,
  settlements: { title: 'Settlements', description: 'Your payouts: gross, refunds, vendor fees, net and payment status.', icon: '⇄' },
  vendor_costs: { title: 'Processing fees', description: 'Succeeded payments with the vendor fee taken from your payouts, as stored at processing time.', icon: '⬡' },
  invoices: { title: 'Subscription invoices', description: 'Your Payvo subscription invoices issued in the period.', icon: '↻' },
};

/** Longest period one report covers. */
export const REPORT_MAX_DAYS = 366;
/** Rows above this are cut; narrow the period. */
export const REPORT_MAX_ROWS = 100_000;

const isoDate = z.iso.date('Use a date (YYYY-MM-DD)');
export const reportQuerySchema = z
  .object({ from: isoDate, to: isoDate, mode: modeSchema, merchantId: z.string().max(64).optional() })
  .refine((q) => q.from <= q.to, { message: 'The start date must be on or before the end date', path: ['to'] })
  .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 < REPORT_MAX_DAYS, {
    message: `Choose at most ${REPORT_MAX_DAYS} days`,
    path: ['to'],
  });
export type ReportQuery = z.infer<typeof reportQuerySchema>;

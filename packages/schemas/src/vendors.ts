import { z } from 'zod';
import { countrySchema, type Country } from './common.js';
import { currencySchema, type Currency } from './money.js';
import { paymentMethodSchema, type PaymentMethod } from './payment-methods.js';

/**
 * Vendor integrations are code adapters (ADR-001, Phase 3 decision). A vendor record must name
 * one; the adapter fixes the API base URL so credentials are only ever sent to the real vendor.
 */
/** `simulator` is Payvo's built-in test processor: test mode only, no network, every outcome on demand. */
export const VENDOR_ADAPTERS = ['stripe', 'razorpay', 'simulator'] as const;
export type VendorAdapterId = (typeof VENDOR_ADAPTERS)[number];
export const vendorAdapterSchema = z.enum(VENDOR_ADAPTERS);

export const VENDOR_ADAPTER_INFO: Record<
  VendorAdapterId,
  {
    name: string;
    baseUrl: string;
    keyIdLabel: string;
    secretLabel: string;
    methods: readonly PaymentMethod[];
    /** Refuses live credentials, so it can never take real payments. */
    testOnly: boolean;
  }
> = {
  stripe: { name: 'Stripe', baseUrl: 'https://api.stripe.com', keyIdLabel: 'Publishable key', secretLabel: 'Secret key', methods: ['cards', 'paynow', 'fpx'], testOnly: false },
  razorpay: { name: 'Razorpay', baseUrl: 'https://api.razorpay.com', keyIdLabel: 'Key ID', secretLabel: 'Key secret', methods: ['cards', 'upi', 'netbanking', 'nach'], testOnly: false },
  simulator: {
    name: 'Payvo Test Processor',
    baseUrl: 'Built in (no network calls)',
    keyIdLabel: 'Key ID',
    secretLabel: 'Secret',
    methods: ['cards', 'paynow', 'upi', 'netbanking', 'fpx'],
    testOnly: true,
  },
};

/** DRAFT: being set up, never routed to. ACTIVE: routable (needs an active credential). PAUSED: temporarily not routed. */
export const vendorStatusSchema = z.enum(['DRAFT', 'ACTIVE', 'PAUSED']);
export type VendorStatus = z.infer<typeof vendorStatusSchema>;

const slug = z
  .string()
  .trim()
  .min(2)
  .max(40)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Lowercase letters, numbers and dashes only');

const vendorFields = {
  name: z.string().trim().min(1, 'Required').max(80),
  countries: z.array(countrySchema).min(1, 'Choose at least one country').transform((c) => [...new Set(c)]),
  methods: z.array(paymentMethodSchema).min(1, 'Choose at least one method').transform((m) => [...new Set(m)]),
  notes: z.string().trim().max(2000).optional().transform((v) => v || null),
};

export const vendorCreateSchema = z.object({ ...vendorFields, slug, adapter: vendorAdapterSchema });
export type VendorCreate = z.input<typeof vendorCreateSchema>;

/** Slug and adapter are fixed after creation (webhook URLs and stored credentials depend on them). */
export const vendorUpdateSchema = z
  .object({
    name: vendorFields.name.optional(),
    countries: vendorFields.countries.optional(),
    methods: vendorFields.methods.optional(),
    /** Omit to keep; empty string or null clears. */
    notes: z.string().trim().max(2000).nullable().optional().transform((v) => (v === '' ? null : v)),
    status: vendorStatusSchema.optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), { message: 'Nothing to update' });
export type VendorUpdate = z.input<typeof vendorUpdateSchema>;

export const credentialTypeSchema = z.enum(['live', 'test', 'sandbox']);
export type CredentialType = z.infer<typeof credentialTypeSchema>;

export const vendorCredentialCreateSchema = z.object({
  label: z.string().trim().min(1, 'Required').max(80),
  type: credentialTypeSchema,
  keyId: z.string().trim().min(1, 'Required').max(200),
  secret: z.string().trim().min(8, 'Too short').max(500),
  /** Signing secret the vendor uses for webhooks to Payvo (optional until webhooks go live). */
  webhookSecret: z.string().trim().max(500).optional().transform((v) => v || null),
});
export type VendorCredentialCreate = z.input<typeof vendorCredentialCreateSchema>;

/** Percent as a decimal string with up to 4 dp ("2.9", "0.25"); fixed part in major units ("0.30"). */
export const vendorFeeSchema = z.object({
  method: paymentMethodSchema,
  /** 0–99.9999 %: at most two integer digits. */
  percent: z
    .string()
    .trim()
    .regex(/^\d{1,2}(?:\.\d{1,4})?$/, 'Use a percentage like 2.9 (max 4 decimals)'),
  fixed: z.string().trim().regex(/^\d{1,9}(?:\.\d{1,2})?$/, 'Use an amount like 0.30'),
  currency: currencySchema,
});
/**
 * A vendor's whole fee schedule: at most one fee per method and payment currency. A payment
 * uses the fee for its own method and currency, so the fixed part is always in the payment's
 * currency (owner decision 2026-12-13).
 */
export const vendorFeesUpdateSchema = z.object({ fees: z.array(vendorFeeSchema).max(60) }).refine(
  (b) => new Set(b.fees.map((f) => `${f.method}:${f.currency}`)).size === b.fees.length,
  { message: 'One fee per method and currency', path: ['fees'] },
);
export type VendorFeeInput = z.input<typeof vendorFeeSchema>;

export interface VendorFeeView {
  method: PaymentMethod;
  percent: string;
  fixed: string;
  currency: Currency;
}

export type CredentialStatus = 'active' | 'revoked';

export interface VendorCredentialView {
  id: string;
  label: string;
  type: CredentialType;
  keyId: string;
  /** e.g. "••••3xQ9". The secret itself is never returned. */
  maskedSecret: string;
  hasWebhookSecret: boolean;
  status: CredentialStatus;
  createdAt: string;
  createdBy: string | null;
  lastCheck: HealthCheckView | null;
}

export interface HealthCheckView {
  id: string;
  credentialId: string | null;
  ok: boolean;
  latencyMs: number | null;
  httpStatus: number | null;
  error: string | null;
  checkedAt: string;
}

export interface VendorStats {
  /** Share of successful health checks over the last 30 days (0..1), null if none. */
  uptime: number | null;
  avgLatencyMs: number | null;
  /** Lowest percentage fee across methods, e.g. "0.25". */
  lowestPercent: string | null;
}

export interface VendorSummary {
  id: string;
  slug: string;
  name: string;
  adapter: VendorAdapterId;
  countries: Country[];
  methods: PaymentMethod[];
  status: VendorStatus;
  activeCredentials: number;
  stats: VendorStats;
  createdAt: string;
}

export interface VendorDetail extends VendorSummary {
  notes: string | null;
  baseUrl: string;
  /** Where the vendor should send webhooks. */
  webhookUrl: string;
  fees: VendorFeeView[];
  credentials: VendorCredentialView[];
  recentChecks: HealthCheckView[];
  /** Routing rules that use this vendor (as primary or fallback). */
  routes: { id: string; country: Country; method: PaymentMethod; currency: Currency; as: 'primary' | 'fallback' }[];
  /** Merchants whose payments this vendor accepted, busiest first (top 50). */
  merchants: { id: string; legalName: string; payments: number; lastPaymentAt: string }[];
}

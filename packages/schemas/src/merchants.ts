import { z } from 'zod';
import type { Country } from './common.js';
import type { Currency } from './money.js';
import { paymentModeSchema, type PaymentMode } from './payments.js';

export const merchantStatusSchema = z.enum(['INVITED', 'EMAIL_OPENED', 'IN_PROGRESS', 'PENDING_REVIEW', 'APPROVED', 'REJECTED']);
export type MerchantStatus = z.infer<typeof merchantStatusSchema>;

export const MERCHANT_STATUS_LABELS: Record<MerchantStatus, string> = {
  INVITED: 'Invited',
  EMAIL_OPENED: 'Email Opened',
  IN_PROGRESS: 'In Progress',
  PENDING_REVIEW: 'Pending Review',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

export const merchantListQuerySchema = z.object({ status: merchantStatusSchema.optional() });

export interface MerchantSummary {
  id: string;
  legalName: string;
  country: Country;
  status: MerchantStatus;
  ownerEmail: string | null;
  /** Current subscription plan (Phase 7); null before approval or without a subscription. */
  plan: { id: string; name: string; custom: boolean } | null;
  /** Succeeded payment volume to date per mode and currency, largest first (no FX: never summed across currencies). */
  volume: Record<PaymentMode, VolumeLine[]>;
  /** Number of sub-accounts (at least 1: the default account). */
  accountCount: number;
  createdAt: string;
}

export interface VolumeLine {
  currency: Currency;
  /** Minor units. */
  amount: number;
}

export interface MerchantDetail extends MerchantSummary {
  owner: { name: string | null; email: string; status: string } | null;
  expectedMonthlyVolume: string | null;
  stats: { payments: number; succeeded: number; live: number; test: number };
}

/**
 * Merchant sub-accounts (owner decision 2026-12-13), e.g. one per store or brand. Each has its own
 * API keys and payments; a payout goes to the account's linked bank account when it names one.
 */
export const ACCOUNT_ID_PATTERN = /^acc_[A-Za-z0-9_-]{6,40}$/;
const accountName = z.string().trim().min(1, 'Required').max(60);
/** One of the merchant's onboarding bank account ids, or null to choose by payout currency. */
const bankAccountIdField = z.string().regex(/^[A-Za-z0-9_-]{6,40}$/).nullable();

export const merchantAccountCreateSchema = z.object({ name: accountName, bankAccountId: bankAccountIdField.default(null) });
export type MerchantAccountCreate = z.input<typeof merchantAccountCreateSchema>;
export const merchantAccountUpdateSchema = z
  .object({ name: accountName.optional(), bankAccountId: bankAccountIdField.optional() })
  .refine((b) => b.name !== undefined || b.bankAccountId !== undefined, 'Nothing to update');
export type MerchantAccountUpdate = z.input<typeof merchantAccountUpdateSchema>;

/** One of the merchant's onboarding bank accounts, as offered for an account's payouts. */
export interface PayoutBankOption {
  id: string;
  bankName: string;
  currency: Currency;
  last4: string;
  primary: boolean;
}

export interface MerchantAccountView {
  id: string;
  name: string;
  isDefault: boolean;
  /** The linked payout bank account; null = chosen by payout currency (primary first). */
  bank: PayoutBankOption | null;
  keys: { active: number };
  payments: Record<PaymentMode, number>;
  volume: Record<PaymentMode, VolumeLine[]>;
  createdAt: string;
}

export interface MerchantAccountList {
  data: MerchantAccountView[];
  /** Bank accounts an account can be linked to. */
  bankAccounts: PayoutBankOption[];
}

/** Merchant API keys (`pvsk_test_…` / `pvsk_live_…`): issued by admins until merchants get a dashboard. */
/** What a /v1 key can reach: each resource, read (GET) or write (everything else). */
export const MERCHANT_KEY_RESOURCES = ['payments', 'refunds', 'checkout', 'mandates'] as const;
export type MerchantKeyResource = (typeof MERCHANT_KEY_RESOURCES)[number];
export const MERCHANT_KEY_SCOPES = MERCHANT_KEY_RESOURCES.flatMap((r) => [`${r}:read`, `${r}:write`] as const);
export type MerchantKeyScope = `${MerchantKeyResource}:${'read' | 'write'}`;
export const MERCHANT_KEY_RESOURCE_LABELS: Record<MerchantKeyResource, string> = {
  payments: 'Payments',
  refunds: 'Refunds',
  checkout: 'Checkout sessions',
  mandates: 'Mandates',
};
/** Most addresses a key can be locked to. */
export const MERCHANT_KEY_MAX_IPS = 20;
/** Requests one secret key may make per minute on /v1; more get 429 RATE_LIMITED. */
export const MERCHANT_KEY_RATE_LIMIT_PER_MINUTE = 1200;

const ipOrRange = z.union([z.ipv4(), z.ipv6(), z.cidrv4(), z.cidrv6()], { error: 'Enter an IP address or range, e.g. 203.0.113.7 or 203.0.113.0/24' });

export const merchantApiKeyCreateSchema = z.object({
  label: z.string().trim().min(1, 'Required').max(80),
  mode: paymentModeSchema,
  /** The sub-account the key acts for; defaults to the merchant's default account. */
  accountId: z.string().regex(ACCOUNT_ID_PATTERN, 'Choose an account').optional(),
  /** Least privilege: what the key may do. Defaults to everything. Fixed for the key's life. */
  scopes: z
    .array(z.enum(MERCHANT_KEY_SCOPES as [MerchantKeyScope, ...MerchantKeyScope[]]))
    .min(1, 'Choose at least one permission')
    .default([...MERCHANT_KEY_SCOPES])
    .transform((s) => MERCHANT_KEY_SCOPES.filter((x) => s.includes(x))),
  /** Requests only from these addresses or ranges; empty = any. Fixed for the key's life. */
  allowedIps: z
    .array(z.string().trim().pipe(ipOrRange))
    .max(MERCHANT_KEY_MAX_IPS, `At most ${MERCHANT_KEY_MAX_IPS} addresses`)
    .default([])
    .transform((ips) => [...new Set(ips)]),
});
export type MerchantApiKeyCreate = z.input<typeof merchantApiKeyCreateSchema>;

/** An account to pick when issuing a key. */
export type MerchantAccountOption = Pick<MerchantAccountView, 'id' | 'name'>;

export interface MerchantApiKeyView {
  id: string;
  label: string;
  mode: PaymentMode;
  maskedKey: string;
  account: { id: string; name: string };
  scopes: MerchantKeyScope[];
  /** Empty: any address. */
  allowedIps: string[];
  status: 'active' | 'revoked';
  createdAt: string;
  createdBy: string | null;
  lastUsedAt: string | null;
}

export interface MerchantApiKeyCreated {
  key: MerchantApiKeyView;
  secret: string;
}

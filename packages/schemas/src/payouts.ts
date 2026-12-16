import { z } from 'zod';
import { currencySchema, type Currency } from './money.js';
import { paymentModeSchema, type PaymentMode } from './payments.js';

/**
 * Payout providers (owner decision 2026-12-13): Payvo Finance chooses how each settlement is paid
 * out. A provider sends the bank transfer through its API; "manual" (no provider) means Finance
 * transfers outside Payvo and marks the settlement paid. Each currency can have a default
 * provider per mode, and Finance can pick another for a single settlement.
 */
export const PAYOUT_ADAPTERS = ['razorpayx', 'simulator'] as const;
export type PayoutAdapterId = (typeof PAYOUT_ADAPTERS)[number];

export interface PayoutCredentialField {
  key: string;
  label: string;
  /** Secret fields are encrypted at rest and never shown again. */
  secret: boolean;
  placeholder: string;
}

export interface PayoutAdapterInfo {
  name: string;
  /** Currencies the provider can pay out. */
  currencies: readonly Currency[];
  /** Test-only adapters can only be added for test mode. */
  testOnly: boolean;
  fields: readonly PayoutCredentialField[];
  /** Where to point the provider's webhooks, if it sends them. */
  webhooks: boolean;
  note: string;
}

export const PAYOUT_ADAPTER_INFO: Record<PayoutAdapterId, PayoutAdapterInfo> = {
  razorpayx: {
    name: 'RazorpayX',
    currencies: ['INR'],
    testOnly: false,
    fields: [
      { key: 'keyId', label: 'Key ID', secret: false, placeholder: 'rzp_live_…' },
      { key: 'keySecret', label: 'Key secret', secret: true, placeholder: '' },
      { key: 'accountNumber', label: 'RazorpayX account number', secret: false, placeholder: 'Account payouts are sent from' },
    ],
    webhooks: true,
    note: 'IMPS up to INR 5,00,000, NEFT above. The merchant’s IFSC is taken from the bank account’s branch code.',
  },
  simulator: {
    name: 'Payvo Test Payouts',
    currencies: ['SGD', 'USD', 'INR', 'MYR', 'IDR', 'THB', 'PHP', 'VND'],
    testOnly: true,
    fields: [],
    webhooks: false,
    note: 'Built in. Transfers complete a few minutes after sending; nothing leaves Payvo. An account number ending in 0000 fails, to rehearse a bounced transfer.',
  },
};

export const payoutProviderCreateSchema = z
  .object({
    name: z.string().trim().min(2, 'Required').max(60),
    adapter: z.enum(PAYOUT_ADAPTERS),
    mode: paymentModeSchema,
    currencies: z.array(currencySchema).min(1, 'Choose at least one currency').max(8),
    credentials: z.record(z.string(), z.string().trim().max(500)).default({}),
    webhookSecret: z.string().trim().max(500).optional().transform((v) => v || null),
  })
  .strict();
export type PayoutProviderCreate = z.input<typeof payoutProviderCreateSchema>;

export const payoutProviderUpdateSchema = z
  .object({
    name: z.string().trim().min(2, 'Required').max(60).optional(),
    currencies: z.array(currencySchema).min(1, 'Choose at least one currency').max(8).optional(),
    active: z.boolean().optional(),
  })
  .strict();

/** The default way to pay `currency` settlements in `mode`; null provider = manual transfer. */
export const payoutDefaultSchema = z.object({ mode: paymentModeSchema, currency: currencySchema, providerId: z.string().max(64).nullable() }).strict();
export type PayoutDefaultInput = z.infer<typeof payoutDefaultSchema>;

export const sendSettlementSchema = z.object({ providerId: z.string().min(1).max(64) }).strict();

export interface PayoutProviderView {
  id: string;
  name: string;
  adapter: PayoutAdapterId;
  mode: PaymentMode;
  currencies: Currency[];
  active: boolean;
  /** Non-secret credential values (e.g. key id, source account) for recognising the provider. */
  credentialHint: string | null;
  hasWebhookSecret: boolean;
  /** POST target for the provider's webhooks. */
  webhookUrl: string;
  createdAt: string;
}

export interface PayoutDefaultView {
  mode: PaymentMode;
  currency: Currency;
  provider: { id: string; name: string } | null;
}

export interface PayoutProviderList {
  data: PayoutProviderView[];
  defaults: PayoutDefaultView[];
}

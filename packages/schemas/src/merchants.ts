import { z } from 'zod';
import type { Country } from './common.js';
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
  createdAt: string;
}

export interface MerchantDetail extends MerchantSummary {
  owner: { name: string | null; email: string; status: string } | null;
  expectedMonthlyVolume: string | null;
  stats: { payments: number; succeeded: number; live: number; test: number };
}

/** Merchant API keys (`pvsk_test_…` / `pvsk_live_…`): issued by admins until merchants get a dashboard. */
export const merchantApiKeyCreateSchema = z.object({
  label: z.string().trim().min(1, 'Required').max(80),
  mode: paymentModeSchema,
});
export type MerchantApiKeyCreate = z.input<typeof merchantApiKeyCreateSchema>;

export interface MerchantApiKeyView {
  id: string;
  label: string;
  mode: PaymentMode;
  maskedKey: string;
  status: 'active' | 'revoked';
  createdAt: string;
  createdBy: string | null;
  lastUsedAt: string | null;
}

export interface MerchantApiKeyCreated {
  key: MerchantApiKeyView;
  secret: string;
}

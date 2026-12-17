import { z } from 'zod';
import { emailSchema } from './auth.js';
import type { PaymentStatus } from './payments.js';

/**
 * Customer data rights (Singapore PDPA, India DPDP): find what Payvo holds about a customer,
 * by email, and erase it. Staff search every merchant; a merchant's team only its own customers.
 * Sent in a POST body, never a URL, so the address stays out of access logs.
 */
export const customerLookupSchema = z.object({ email: emailSchema });
export type CustomerLookup = z.input<typeof customerLookupSchema>;

/** Most payments listed in a lookup; the counts cover all of them. */
export const CUSTOMER_LOOKUP_LIMIT = 50;

export interface CustomerDataSummary {
  email: string;
  payments: number;
  checkoutSessions: number;
  mandates: number;
  /** Pending or active mandates: erasure waits until they are cancelled or end. */
  openMandates: number;
  recentPayments: {
    id: string;
    /** Staff lookups only: whose customer it is. */
    merchant: string | null;
    amount: number;
    currency: string;
    status: PaymentStatus;
    createdAt: string;
  }[];
}

/**
 * What an erasure removed. Payments, sessions and mandates stay (financial records the law
 * requires us to keep), without the customer's email and name.
 */
export interface CustomerErasureResult {
  payments: number;
  checkoutSessions: number;
  mandates: number;
  webhookEvents: number;
}

/** How long personal data is kept (API settings; shown to staff). */
export interface RetentionPolicy {
  /** Customer email and name on payments, sessions and ended mandates. */
  customerDataDays: number;
  /** Webhook events and delivery logs, which embed customer details. */
  webhookEventDays: number;
}

import { z } from 'zod';
import { metadataSchema } from './common.js';
import type { Currency } from './money.js';
import type { PaymentMode } from './payments.js';

/**
 * Refunds (Phase 8). Owner decision 2026-12-13: merchants refund through the API and staff
 * from the admin panel, with no approval step; the refund goes to the vendor at once.
 * Full or partial, up to the amount not yet refunded. Amounts are minor units.
 */

export const REFUND_STATUSES = ['pending', 'succeeded', 'failed'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];
export const refundStatusSchema = z.enum(REFUND_STATUSES);

export const REFUND_REASONS = ['requested_by_customer', 'duplicate', 'fraudulent', 'other'] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];
export const REFUND_REASON_LABELS: Record<RefundReason, string> = {
  requested_by_customer: 'Requested by customer',
  duplicate: 'Duplicate payment',
  fraudulent: 'Fraudulent',
  other: 'Other',
};

const refundFields = {
  /** Minor units; omit for the whole remaining amount. */
  amount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional().describe('Minor units. Omit to refund everything not yet refunded.'),
  reason: z.enum(REFUND_REASONS).default('requested_by_customer').describe('Why the payment is refunded.'),
  note: z.string().trim().max(500).optional().describe('An internal note, never shown to the customer.'),
};

/** POST /v1/refunds (header `Idempotency-Key` required). */
export const createRefundSchema = z
  .object({
    paymentId: z.string().min(1).max(64).describe('The succeeded payment to refund.'),
    ...refundFields,
    metadata: metadataSchema.optional(),
  })
  .strict();
export type CreateRefund = z.input<typeof createRefundSchema>;

/** POST /admin/payments/:id/refunds */
export const adminRefundSchema = z.object(refundFields).strict();
export type AdminRefundInput = z.input<typeof adminRefundSchema>;

export const refundListQuerySchema = z.object({
  paymentId: z.string().max(64).optional().describe("Only this payment's refunds."),
  limit: z.coerce.number().int().min(1).max(100).default(25).describe('How many to return (1 to 100).'),
  startingAfter: z.string().max(64).optional().describe('A refund id: return the refunds created before it (pagination).'),
});
export type RefundListQuery = z.infer<typeof refundListQuerySchema>;

/** Public refund object. */
export interface RefundView {
  id: string;
  object: 'refund';
  mode: PaymentMode;
  /** The merchant sub-account it belongs to (`acc_…`). */
  accountId: string;
  paymentId: string;
  amount: number;
  currency: Currency;
  status: RefundStatus;
  reason: RefundReason;
  note: string | null;
  metadata: Record<string, string>;
  failure: { code: string; message: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface RefundList {
  object: 'list';
  data: RefundView[];
  hasMore: boolean;
}

export const adminRefundQuerySchema = z.object({
  status: refundStatusSchema.optional(),
  merchantId: z.string().max(64).optional(),
  paymentId: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(64).optional(),
});
export type AdminRefundQuery = z.infer<typeof adminRefundQuerySchema>;

export interface AdminRefundView extends RefundView {
  merchant: { id: string; legalName: string };
  account: { id: string; name: string };
  vendor: { id: string; name: string } | null;
  vendorReference: string | null;
  /** Who asked for it: the merchant's API key, or a staff member's name. */
  initiatedBy: { type: 'merchant' | 'admin'; name: string };
  settlementId: string | null;
}

export interface AdminRefundPage {
  stats: { pending: number; succeeded30d: number; failed30d: number };
  data: AdminRefundView[];
  nextCursor: string | null;
}

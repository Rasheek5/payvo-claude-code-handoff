import type { PaymentMode } from '@payvo/schemas';

/**
 * Who owns an API object: a merchant sub-account in one mode. Every /v1 key belongs to exactly one
 * account and only sees that account's payments, sessions, mandates and refunds.
 */
export interface AccountScope {
  merchantId: string;
  accountId: string;
  mode: PaymentMode;
}

/** Fields to store on a new row, and to filter by when looking one up for its owner. */
export const ownedBy = (s: AccountScope) => ({ merchantId: s.merchantId, accountId: s.accountId, mode: s.mode });

/** The per-account idempotency unique key used by payments, sessions, mandates and refunds. */
export const idempotencyKeyOf = (s: AccountScope, idempotencyKey: string) => ({
  accountId_mode_idempotencyKey: { accountId: s.accountId, mode: s.mode, idempotencyKey },
});

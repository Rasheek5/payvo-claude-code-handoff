import type { BankAccount, Currency, PaymentMode, PayoutAdapterId } from '@payvo/schemas';

/** Decrypted provider credentials, keyed by PAYOUT_ADAPTER_INFO[adapter].fields. In memory only. */
export type PayoutCredentials = Readonly<Record<string, string>>;

/** Where a provider stands on one transfer. */
export type PayoutState = 'processing' | 'paid' | 'failed';

export interface PayoutTransfer {
  settlementId: string;
  /** Same key for every retry of one send, so the provider never makes two transfers. */
  idempotencyKey: string;
  /** Minor units. */
  amount: number;
  currency: Currency;
  bank: BankAccount;
  /** Shown on the merchant's bank statement. */
  narration: string;
}

export interface PayoutStatus {
  state: PayoutState;
  /** Bank reference (e.g. UTR) once paid; becomes the settlement's paid reference. */
  bankReference: string | null;
  failureReason: string | null;
}

/**
 * sent: the provider accepted the transfer. unknown: no answer (network, 5xx); the transfer may
 * exist, so it must be retried with the same idempotency key, never treated as not sent.
 * not_sent: the provider refused the call itself (credentials, rate limit); safe to choose again.
 * rejected: the provider refused this transfer (e.g. invalid account).
 */
export type PayoutSendResult =
  | ({ kind: 'sent'; reference: string } & PayoutStatus)
  | { kind: 'unknown'; error: string }
  | { kind: 'not_sent'; error: string }
  | { kind: 'rejected'; error: string };

export type PayoutStatusResult = ({ ok: true } & PayoutStatus) | { ok: false; error: string };

export interface PayoutEvent {
  reference: string;
  status: PayoutStatus;
}

export interface PayoutAdapter {
  readonly id: PayoutAdapterId;
  /** Format checks on credentials before they are stored; a message, or null when fine. */
  validateCredentials(credentials: PayoutCredentials, mode: PaymentMode): string | null;
  send(credentials: PayoutCredentials, transfer: PayoutTransfer): Promise<PayoutSendResult>;
  getStatus(credentials: PayoutCredentials, reference: string): Promise<PayoutStatusResult>;
  verifyWebhookSignature(rawBody: string, headers: Record<string, string | undefined>, secret: string): boolean;
  /** The payout a webhook is about, or null for events Payvo doesn't use. */
  parseWebhook(rawBody: string): PayoutEvent | null;
}

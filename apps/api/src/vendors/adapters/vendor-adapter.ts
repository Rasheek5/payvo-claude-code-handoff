import type { CredentialType, Currency, PaymentMethod, PaymentStatus, VendorAdapterId } from '@payvo/schemas';

export interface AdapterCredential {
  type: CredentialType;
  keyId: string;
  secret: string;
}

export interface CredentialCheckResult {
  ok: boolean;
  httpStatus: number | null;
  latencyMs: number | null;
  /** Human-readable reason; never contains secrets. */
  error: string | null;
}

export interface WebhookSignatureInput {
  rawBody: string;
  headers: Record<string, string | undefined>;
  secret: string;
  now: Date;
}

export interface VendorPaymentRequest {
  /** Payvo payment id; also sent as the vendor idempotency key. */
  paymentId: string;
  amount: number;
  currency: Currency;
  method: PaymentMethod;
  reference: string;
  description: string | null;
  customerEmail: string | null;
}

interface CallMeta {
  httpStatus: number | null;
  latencyMs: number | null;
}

/**
 * created: the vendor accepted the payment. retryable_error: try the fallback vendor (network,
 * 5xx, rate limit, our credentials rejected, method unsupported). rejected: the payment itself is
 * invalid at the vendor; trying another vendor won't help.
 */
export interface VendorPaymentCreated {
  kind: 'created';
  vendorReference: string;
  /** Secret the hosted checkout needs to complete the payment at the vendor (Stripe client_secret). */
  clientSecret: string | null;
  status: Extract<PaymentStatus, 'pending' | 'processing' | 'succeeded'>;
}

export type VendorPaymentResult =
  | (VendorPaymentCreated & CallMeta)
  | ({ kind: 'retryable_error'; error: string } & CallMeta)
  | ({ kind: 'rejected'; error: string } & CallMeta);

/** A vendor webhook reduced to what Payvo needs. */
export interface VendorEvent {
  eventId: string;
  type: string;
  vendorReference: string;
  /** New payment status, or null when the event doesn't change it (e.g. one failed attempt the customer can retry). */
  status: PaymentStatus | null;
  failure: { code: string; message: string } | null;
}

/** One implementation per vendor (docs/04). Refunds and captures arrive with Phase 8. */
export interface VendorAdapter {
  readonly id: VendorAdapterId;
  /** Rejects obviously wrong keys before they're stored (e.g. a test key saved as live). Null = looks valid. */
  validateFormat(cred: Pick<AdapterCredential, 'type' | 'keyId' | 'secret'>): string | null;
  /** Calls a cheap authenticated endpoint to prove the credentials work. */
  checkCredentials(cred: AdapterCredential): Promise<CredentialCheckResult>;
  /** Creates the payment at the vendor (Stripe PaymentIntent, Razorpay Order). */
  createPayment(cred: AdapterCredential, payment: VendorPaymentRequest): Promise<VendorPaymentResult>;
  verifyWebhookSignature(input: WebhookSignatureInput): boolean;
  /** Null for event types Payvo doesn't act on. Only call after the signature is verified. */
  parseWebhook(rawBody: string, headers: Record<string, string | undefined>): VendorEvent | null;
}

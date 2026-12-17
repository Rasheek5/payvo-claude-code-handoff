import type {
  CheckoutAction,
  CheckoutMethod,
  CredentialType,
  Currency,
  MandateAction,
  MandateMethod,
  MandateStatus,
  PaymentMethod,
  PaymentStatus,
  RefundReason,
  RefundStatus,
  VendorAdapterId,
} from '@payvo/schemas';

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
  /** The vendor's mandate id when charging an eGIRO / NACH mandate. */
  mandateReference: string | null;
}

export interface CallMeta {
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

/** Outcome of a vendor call that creates something: what was created, or why not. */
export type VendorCallResult<Created> =
  | (Created & CallMeta)
  | ({ kind: 'retryable_error'; error: string } & CallMeta)
  | ({ kind: 'rejected'; error: string } & CallMeta);

export type VendorPaymentResult = VendorCallResult<VendorPaymentCreated>;

export interface VendorFailure {
  code: string;
  message: string;
}

/** A vendor webhook reduced to what Payvo needs. */
export type VendorEvent =
  | {
      object: 'payment';
      eventId: string;
      type: string;
      vendorReference: string;
      /** New payment status, or null when the event doesn't change it (e.g. one failed attempt the customer can retry). */
      status: PaymentStatus | null;
      failure: VendorFailure | null;
    }
  | {
      object: 'refund';
      eventId: string;
      type: string;
      /** The vendor's refund id. */
      vendorReference: string;
      status: RefundStatus | null;
      failure: VendorFailure | null;
    };

// ── refunds ──

export interface VendorRefundRequest {
  /** Payvo refund id; also the vendor idempotency key. */
  refundId: string;
  /** The vendor's reference for the payment (Stripe PaymentIntent, Razorpay Order). */
  paymentReference: string;
  amount: number;
  currency: Currency;
  reason: RefundReason;
}

export type VendorRefundResult = VendorCallResult<{ kind: 'created'; vendorReference: string; status: Extract<RefundStatus, 'pending' | 'succeeded'> }>;

export type VendorRefundStatusResult = { ok: true; status: RefundStatus | null; failure: VendorFailure | null } | { ok: false; error: string };

// ── mandates ──

export interface VendorMandateRequest {
  /** Payvo mandate id; also the vendor idempotency key. */
  mandateId: string;
  method: MandateMethod;
  currency: Currency;
  maxAmount: number;
  frequency: string;
  reference: string;
  customerEmail: string;
  customerName: string | null;
  validUntil: string | null;
}

export type VendorMandateResult = VendorCallResult<{ kind: 'created'; vendorReference: string }>;

export type MandateActionResult = { ok: true; action: MandateAction } | { ok: false; error: string; rejected: boolean };

export type VendorMandateStatusResult =
  | { ok: true; status: Exclude<MandateStatus, 'expired'> | null; failure: VendorFailure | null }
  | { ok: false; error: string };

/** The vendor's current view of a payment. `status: null` = nothing new to apply. */
export type VendorStatusResult =
  | { ok: true; status: PaymentStatus | null; failure: { code: string; message: string } | null }
  | { ok: false; error: string };

export interface CheckoutActionRequest {
  vendorReference: string;
  /** Decrypted client secret stored at creation (Stripe), if any. */
  clientSecret: string | null;
  method: CheckoutMethod;
  /** Payvo bank id (CHECKOUT_BANKS) for redirect methods. */
  bank: string | null;
  /** Where a redirect method sends the customer back to. Null when the caller gave none. */
  returnUrl: string | null;
}

/** `rejected`: the vendor refused this payment (fail it); otherwise the error is temporary. */
export type CheckoutActionResult = { ok: true; action: CheckoutAction } | { ok: false; error: string; rejected: boolean };

/** One implementation per vendor (docs/04). */
export interface VendorAdapter {
  readonly id: VendorAdapterId;
  /** Rejects obviously wrong keys before they're stored (e.g. a test key saved as live). Null = looks valid. */
  validateFormat(cred: Pick<AdapterCredential, 'type' | 'keyId' | 'secret'>): string | null;
  /** Calls a cheap authenticated endpoint to prove the credentials work. */
  checkCredentials(cred: AdapterCredential): Promise<CredentialCheckResult>;
  /** Creates the payment at the vendor (Stripe PaymentIntent, Razorpay Order). */
  createPayment(cred: AdapterCredential, payment: VendorPaymentRequest): Promise<VendorPaymentResult>;
  /** What the hosted checkout page must do to complete the payment (Phase 5). */
  checkoutAction(cred: AdapterCredential, req: CheckoutActionRequest): Promise<CheckoutActionResult>;
  /** Asks the vendor for the payment's status (checkout "sync", reconciliation). */
  getStatus(cred: AdapterCredential, vendorReference: string): Promise<VendorStatusResult>;
  /** Refunds (part of) a succeeded payment with the same credential that took it. */
  refund(cred: AdapterCredential, req: VendorRefundRequest): Promise<VendorRefundResult>;
  getRefundStatus(cred: AdapterCredential, vendorReference: string): Promise<VendorRefundStatusResult>;
  /** Direct debit mandates (eGIRO / NACH). Vendors without them return a retryable error, so routing moves on. */
  createMandate(cred: AdapterCredential, req: VendorMandateRequest): Promise<VendorMandateResult>;
  /** What the hosted authorisation page must do once the customer picked their bank. */
  mandateAction(cred: AdapterCredential, req: { vendorReference: string; bank: string; returnUrl: string }): Promise<MandateActionResult>;
  getMandateStatus(cred: AdapterCredential, vendorReference: string): Promise<VendorMandateStatusResult>;
  cancelMandate(cred: AdapterCredential, vendorReference: string): Promise<{ ok: boolean; error: string | null }>;
  verifyWebhookSignature(input: WebhookSignatureInput): boolean;
  /** Null for event types Payvo doesn't act on. Only call after the signature is verified. */
  parseWebhook(rawBody: string, headers: Record<string, string | undefined>): VendorEvent | null;
}

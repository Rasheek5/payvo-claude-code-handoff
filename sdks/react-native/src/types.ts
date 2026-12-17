/** How a checkout ended, as Payvo reports it (sdks/PROTOCOL.md). Same shape as the web SDK's. */
export type CheckoutResult =
  /** Paid. Fulfil the order from the `payment.succeeded` webhook, not from here. */
  | { status: 'completed'; sessionId: string; paymentId: string }
  /** Paid or paying, not confirmed yet (bank transfer, QR, review). It may still succeed: wait for the webhook. */
  | { status: 'processing'; sessionId: string; paymentId: string }
  /** The customer left without paying. */
  | { status: 'canceled'; sessionId: string }
  /** The session ran out before it was paid. Create a new one to try again. */
  | { status: 'expired'; sessionId: string }
  /** The SDK couldn't tell. The payment may still have gone through: check from your server. */
  | { status: 'failed'; sessionId: string | null; error: CheckoutError };

export type CheckoutStatus = CheckoutResult['status'];

export const CHECKOUT_ERROR_CODES = [
  'invalid_session_id',
  'invalid_configuration',
  'session_not_found',
  'network_error',
  'unexpected_response',
  'already_open',
] as const;
export type CheckoutErrorCode = (typeof CHECKOUT_ERROR_CODES)[number];

export interface CheckoutError {
  code: CheckoutErrorCode;
  message: string;
}

export interface OpenCheckoutOptions {
  /** The hosted checkout. Default `https://pay.payvo.io`; `http://10.0.2.2:<port>` (Android emulator) or `http://localhost:<port>` for development. */
  checkoutUrl?: string;
}

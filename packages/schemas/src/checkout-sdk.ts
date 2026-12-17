/**
 * The contract between the hosted checkout (pay.payvo.io) and Payvo's client SDKs (web,
 * Android, iOS, React Native, Flutter). sdks/PROTOCOL.md describes it; sdks/protocol/vectors.json
 * holds cases every SDK's tests run.
 *
 * Security model: what the page signals is only a hint to look now. The SDKs always read the
 * outcome from Payvo (CheckoutSdkResult), so a spoofed signal can't fake a payment. Merchants
 * still fulfil orders from webhooks or their server, never from the app.
 */

/** Checkout session ids, as issued by the API. SDKs refuse anything else before loading a page. */
export const CHECKOUT_SESSION_ID_PATTERN = /^cs_[A-Za-z0-9_-]{20}$/;

export const CHECKOUT_SDK_PLATFORMS = ['web', 'android', 'ios', 'react-native', 'flutter'] as const;
export type CheckoutSdkPlatform = (typeof CHECKOUT_SDK_PLATFORMS)[number];

/** Query parameters an SDK adds to the checkout URL. */
export const CHECKOUT_SDK_QUERY = {
  /** Which SDK opened the page: it then signals the SDK instead of redirecting. */
  platform: 'payvo_sdk',
  /** Web only: the merchant page's origin, to post the signal to. Must be the origin of the session's success or cancel URL. */
  origin: 'payvo_origin',
} as const;

/** Native SDKs: the page navigates here when the customer is done; the SDK intercepts it. */
export const CHECKOUT_SDK_DONE_PATH = '/sdk/done';
/** Web SDK: shown in the popup while the merchant's server creates the session. */
export const CHECKOUT_SDK_START_PATH = '/sdk/start';
/** All SDKs: where they read the outcome. `GET <checkout>/sdk/v1/sessions/<id>`, CORS-enabled, no cookies. */
export const checkoutSdkResultPath = (sessionId: string) => `/sdk/v1/sessions/${sessionId}`;

/** Why the page is signalling. A hint only: the SDK reads the outcome from Payvo either way. */
export const CHECKOUT_SDK_SIGNALS = ['completed', 'canceled', 'expired'] as const;
export type CheckoutSdkSignal = (typeof CHECKOUT_SDK_SIGNALS)[number];

/** Web SDK: the message the page posts to the window that opened it. */
export interface CheckoutSdkMessage {
  source: 'payvo-checkout';
  version: 1;
  sessionId: string;
  signal: CheckoutSdkSignal;
}

/**
 * The outcome as Payvo sees it.
 * - `completed`: paid. `paymentId` is the payment.
 * - `processing`: the customer paid or is paying, and the processor hasn't confirmed yet (bank
 *   transfers, QR codes, held for review). It may still succeed: wait for the webhook.
 * - `open`: nothing paid (the SDK reports this as canceled when the customer closes the page).
 * - `expired`: the session ran out unpaid.
 */
export const CHECKOUT_SDK_RESULT_STATUSES = ['open', 'completed', 'processing', 'expired'] as const;
export type CheckoutSdkResultStatus = (typeof CHECKOUT_SDK_RESULT_STATUSES)[number];

export interface CheckoutSdkResult {
  object: 'checkout_result';
  sessionId: string;
  status: CheckoutSdkResultStatus;
  paymentId: string | null;
}

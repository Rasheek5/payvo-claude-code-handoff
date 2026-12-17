import {
  CHECKOUT_SDK_DONE_PATH,
  CHECKOUT_SDK_PLATFORMS,
  CHECKOUT_SDK_QUERY,
  type CheckoutSdkMessage,
  type CheckoutSdkPlatform,
  type CheckoutSdkSignal,
  type PublicCheckoutView,
} from '@payvo/schemas';

/**
 * Checkout opened by a Payvo client SDK (packages/schemas/src/checkout-sdk.ts). Instead of
 * redirecting to the merchant's URLs, the page tells the SDK the customer is done. The signal is
 * only a hint: SDKs read the outcome from Payvo, so nothing here needs to be trusted.
 */
export interface SdkContext {
  platform: CheckoutSdkPlatform;
  /** Web: the merchant page to post the signal to. */
  origin: string | null;
}

const storageKey = (sessionId: string) => `payvo:sdk:${sessionId}`;
const isPlatform = (v: unknown): v is CheckoutSdkPlatform => CHECKOUT_SDK_PLATFORMS.includes(v as CheckoutSdkPlatform);

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * Web: the signal may only go to one of the merchant's own origins, those of the session's
 * success and cancel URLs (set by the merchant's server with its secret key). A page that opens
 * someone else's checkout in a popup hears nothing.
 */
function validated(platform: unknown, origin: unknown, session: PublicCheckoutView): SdkContext | null {
  if (!isPlatform(platform)) return null;
  if (platform !== 'web') return { platform, origin: null };
  const allowed = [originOf(session.successUrl), originOf(session.cancelUrl)];
  return typeof origin === 'string' && allowed.includes(origin) ? { platform, origin } : null;
}

/**
 * From the URL on first load, then from this tab's storage: a bank or 3-D Secure page returns
 * the customer to /c/:id without the SDK's parameters, and the page must still signal.
 */
export function readSdkContext(session: PublicCheckoutView, search: URLSearchParams, storage: Storage): SdkContext | null {
  const key = storageKey(session.id);
  const fromUrl = search.get(CHECKOUT_SDK_QUERY.platform);
  if (fromUrl) {
    const ctx = validated(fromUrl, search.get(CHECKOUT_SDK_QUERY.origin), session);
    if (ctx) storage.setItem(key, JSON.stringify(ctx));
    else storage.removeItem(key);
    return ctx;
  }
  try {
    const stored = JSON.parse(storage.getItem(key) ?? 'null') as Partial<SdkContext> | null;
    return stored && validated(stored.platform, stored.origin, session);
  } catch {
    return null;
  }
}

/**
 * Tells the SDK the customer is done. Returns false when it can't (a web popup whose opener is
 * gone), and the page then redirects as it would without an SDK.
 */
export function signalSdk(ctx: SdkContext, sessionId: string, signal: CheckoutSdkSignal, win: Window = window): boolean {
  if (ctx.platform === 'web') {
    if (!win.opener || !ctx.origin) return false;
    const message: CheckoutSdkMessage = { source: 'payvo-checkout', version: 1, sessionId, signal };
    (win.opener as Window).postMessage(message, ctx.origin);
    return true;
  }
  // Native SDKs watch the web view's navigations and stop at this page.
  const done = new URL(CHECKOUT_SDK_DONE_PATH, win.location.origin);
  done.searchParams.set('session', sessionId);
  done.searchParams.set('signal', signal);
  win.location.assign(done);
  return true;
}

import { browserEnvironment, type Environment, type PopupWindow } from './environment.js';
import { showOverlay } from './overlay.js';
import {
  DEFAULT_CHECKOUT_BASE,
  MESSAGE_SOURCE,
  SIGNALS,
  START_PATH,
  checkoutUrl,
  fetchResult,
  isSessionId,
  normalizeCheckoutBase,
} from './protocol.js';
import { failed, type CheckoutResult } from './types.js';

export interface PayvoCheckoutOptions {
  /** The hosted checkout. Default `https://pay.payvo.io`; `http://localhost:<port>` for development. */
  checkoutUrl?: string;
  /** Dim your page while the payment window is open. Default `true`. */
  overlay?: boolean;
  /**
   * When the browser blocks the payment window: `'redirect'` (default) takes this tab to checkout,
   * which returns to your `successUrl` or `cancelUrl`, and `open()` never resolves; `'fail'`
   * resolves `failed` with `popup_blocked`.
   */
  popupBlocked?: 'redirect' | 'fail';
}

/**
 * The checkout session to open: its id, or a promise for it (or a function returning one).
 * Pass a promise when your server creates the session on click, so the payment window opens
 * during the click, before the browser's popup blocker steps in.
 */
export type SessionSource = string | PromiseLike<string> | (() => string | PromiseLike<string>);

/** How often the SDK checks whether the customer closed the payment window. */
const CLOSED_POLL_MS = 400;

/**
 * Opens Payvo's hosted checkout in a payment window and resolves with how it ended, as Payvo
 * reports it.
 *
 * ```ts
 * const checkout = new PayvoCheckout();
 * payButton.onclick = async () => {
 *   const result = await checkout.open(createSessionOnMyServer()); // Promise<string> of "cs_…"
 *   if (result.status === 'completed') showThanks();
 * };
 * ```
 */
export class PayvoCheckout {
  readonly #base: string | null;
  readonly #options: Required<Omit<PayvoCheckoutOptions, 'checkoutUrl'>>;
  readonly #env: () => Environment;
  #cancel: (() => void) | null = null;
  #busy = false;

  /** @param environment For tests only. */
  constructor(options: PayvoCheckoutOptions = {}, environment: () => Environment = browserEnvironment) {
    this.#base = normalizeCheckoutBase(options.checkoutUrl ?? DEFAULT_CHECKOUT_BASE);
    this.#options = { overlay: options.overlay ?? true, popupBlocked: options.popupBlocked ?? 'redirect' };
    this.#env = environment;
  }

  /** Whether a checkout is open now. */
  get isOpen(): boolean {
    return this.#busy;
  }

  /** Opens checkout. Call it from a click handler. Resolves once, when the customer is done. */
  async open(session: SessionSource): Promise<CheckoutResult> {
    const base = this.#base;
    if (!base) return failed(null, 'invalid_configuration', 'checkoutUrl must be an https origin (or http://localhost for development).');
    if (this.#busy) return failed(null, 'already_open', 'A checkout is already open.');
    this.#busy = true;

    const env = this.#env();
    // Before any await: browsers allow a popup only while handling the click.
    const popup = env.openPopup(new URL(START_PATH, base).toString());
    try {
      let sessionId: unknown;
      try {
        sessionId = await (typeof session === 'function' ? session() : session);
      } catch (e) {
        popup?.close();
        return failed(null, 'session_unavailable', e instanceof Error ? e.message : 'Could not get the checkout session.');
      }
      if (!isSessionId(sessionId)) {
        popup?.close();
        return failed(null, 'invalid_session_id', 'Expected a checkout session id (cs_…) from your server.');
      }

      if (!popup) {
        if (this.#options.popupBlocked === 'fail') return failed(sessionId, 'popup_blocked', 'The browser blocked the payment window.');
        env.redirect(new URL(`/c/${sessionId}`, base).toString());
        return new Promise<never>(() => {}); // this page is navigating away
      }

      // Closed while the session was on its way: nothing to load, just report.
      if (!popup.closed) {
        popup.location.replace(checkoutUrl(base, sessionId, 'web', env.origin));
        await this.#untilDone(env, base, popup, sessionId);
      }
      popup.close();
      return await fetchResult(base, sessionId, { fetch: env.fetch });
    } finally {
      this.#cancel = null;
      this.#busy = false;
    }
  }

  /** Closes the payment window. `open()` then resolves with what Payvo reports (usually `canceled`). */
  close(): void {
    this.#cancel?.();
  }

  /** Resolves when the page signals, the customer closes the window, or `close()` is called. */
  #untilDone(env: Environment, base: string, popup: PopupWindow, sessionId: string): Promise<void> {
    return new Promise<void>((resolve) => {
      const stops: (() => void)[] = [];
      const done = () => {
        for (const stop of stops.splice(0)) stop();
        resolve();
      };
      this.#cancel = done;

      // Only Payvo's page, in our own popup, about our own session. Even then it is only a hint:
      // the result is read from Payvo.
      stops.push(
        env.onMessage((event) => {
          if (event.origin === base && event.source === popup && isSignal(event.data, sessionId)) done();
        }),
      );
      stops.push(env.every(CLOSED_POLL_MS, () => popup.closed && done()));
      if (this.#options.overlay && env.document) {
        stops.push(showOverlay(env.document, { focusPopup: () => popup.focus(), cancel: done }));
      }
    });
  }
}

function isSignal(data: unknown, sessionId: string): boolean {
  const m = data as { source?: unknown; version?: unknown; sessionId?: unknown; signal?: unknown } | null;
  return (
    typeof m === 'object' &&
    m !== null &&
    m.source === MESSAGE_SOURCE &&
    m.version === 1 &&
    m.sessionId === sessionId &&
    SIGNALS.includes(m.signal as (typeof SIGNALS)[number])
  );
}

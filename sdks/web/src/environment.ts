/**
 * What the web SDK needs from the browser. An interface so tests can drive a fake one; the SDK
 * itself only ever uses `browserEnvironment()`.
 */
export interface PopupWindow {
  readonly closed: boolean;
  close(): void;
  focus(): void;
  readonly location: { replace(url: string): void };
}

export interface Environment {
  /** This page's origin: the checkout page posts its signal here. */
  readonly origin: string;
  readonly document: Document | null;
  readonly fetch: typeof fetch;
  /** Opens a popup; null when the browser blocks it. */
  openPopup(url: string): PopupWindow | null;
  /** Fallback when popups are blocked: this tab goes to checkout. */
  redirect(url: string): void;
  /** Subscribes to window messages; returns the unsubscribe. */
  onMessage(listener: (event: MessageEvent) => void): () => void;
  /** Calls `fn` every `ms`; returns the cancel. */
  every(ms: number, fn: () => void): () => void;
}

const POPUP = { width: 480, height: 760 };

export function browserEnvironment(): Environment {
  return {
    origin: window.location.origin,
    document: window.document,
    fetch: window.fetch.bind(window),
    openPopup(url) {
      // Centred on the current window. No `noopener`: the SDK must be able to close the popup
      // and recognise its messages.
      const left = Math.max(0, window.screenX + (window.outerWidth - POPUP.width) / 2);
      const top = Math.max(0, window.screenY + (window.outerHeight - POPUP.height) / 2);
      const features = `popup,width=${POPUP.width},height=${POPUP.height},left=${left},top=${top}`;
      return window.open(url, 'payvo-checkout', features);
    },
    redirect(url) {
      window.location.assign(url);
    },
    onMessage(listener) {
      window.addEventListener('message', listener);
      return () => window.removeEventListener('message', listener);
    },
    every(ms, fn) {
      const id = window.setInterval(fn, ms);
      return () => window.clearInterval(id);
    },
  };
}

/** Script-tag build: `<script src=".../payvo-checkout.global.js">` defines `window.Payvo`. */
import { PayvoCheckout, SDK_VERSION } from './index.js';

declare global {
  interface Window {
    Payvo?: { PayvoCheckout: typeof PayvoCheckout; version: string };
  }
}

window.Payvo = { PayvoCheckout, version: SDK_VERSION };

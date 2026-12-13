import type { CheckoutAction } from '@payvo/schemas';
import { loadScript } from './load-script';

/**
 * Vendor browser SDKs, loaded from the vendor at runtime. Card and bank details are typed into
 * the vendor's own fields or window, so they never reach Payvo (PCI DSS SAQ A).
 */

export interface StripeCardElement {
  mount(el: HTMLElement): void;
  destroy(): void;
  on(event: 'focus' | 'blur', handler: () => void): void;
}
export interface StripeJs {
  elements(): { create(type: 'card', options?: object): StripeCardElement };
  confirmCardPayment(
    clientSecret: string,
    data: { payment_method: { card: StripeCardElement; billing_details?: { name?: string } } },
  ): Promise<{ error?: { message?: string } }>;
}
interface RazorpayInstance {
  open(): void;
}
declare global {
  interface Window {
    Stripe?: (publishableKey: string) => StripeJs;
    Razorpay?: new (options: object) => RazorpayInstance;
  }
}

export async function loadStripe(publishableKey: string): Promise<StripeJs> {
  await loadScript('https://js.stripe.com/v3/');
  if (!window.Stripe) throw new Error('Stripe.js unavailable');
  return window.Stripe(publishableKey);
}

/** Opens Razorpay Checkout for the order. `onPaid` runs when Razorpay reports a completed payment. */
export async function openRazorpay(
  action: Extract<CheckoutAction, { type: 'razorpay' }>,
  info: { merchantName: string; reference: string },
  handlers: { onPaid: () => void; onDismiss: () => void },
): Promise<void> {
  await loadScript('https://checkout.razorpay.com/v1/checkout.js');
  if (!window.Razorpay) throw new Error('Razorpay Checkout unavailable');
  const method = action.method === 'cards' ? 'card' : action.method;
  new window.Razorpay({
    key: action.keyId,
    order_id: action.orderId,
    name: info.merchantName,
    description: info.reference,
    prefill: { method, ...(action.bank ? { bank: action.bank } : {}) },
    theme: { color: '#6C47FF' },
    handler: handlers.onPaid,
    modal: { ondismiss: handlers.onDismiss },
  }).open();
}

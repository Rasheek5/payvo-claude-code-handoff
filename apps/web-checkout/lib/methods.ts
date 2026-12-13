import type { CheckoutMethod } from '@payvo/schemas';

type Badge = { label: string; className: 'badge-instant' | 'badge-popular' | 'badge-redirect' };

export interface MethodDisplay {
  name: string;
  desc: string;
  icon: string;
  badge: Badge | null;
  /** Label in the failure screen's "Try another method" list. */
  retryLabel: string;
}

const INSTANT: Badge = { label: 'Instant', className: 'badge-instant' };
const REDIRECT: Badge = { label: 'Redirect', className: 'badge-redirect' };

/** Copy and icons from payvo-checkout.html. */
export const METHOD_DISPLAY: Record<CheckoutMethod, MethodDisplay> = {
  paynow: {
    name: 'PayNow',
    desc: 'Scan QR or tap with banking app',
    icon: '🇸🇬',
    badge: INSTANT,
    retryLabel: 'Pay with PayNow',
  },
  upi: {
    name: 'UPI',
    desc: 'PhonePe, GPay, Paytm, BHIM & more',
    icon: '🇮🇳',
    badge: INSTANT,
    retryLabel: 'Pay with UPI',
  },
  cards: {
    name: 'Credit / Debit Card',
    desc: 'Visa, Mastercard, Amex, UnionPay',
    icon: '💳',
    badge: { label: 'Popular', className: 'badge-popular' },
    retryLabel: 'Try a different card',
  },
  fpx: {
    name: 'FPX',
    desc: 'Malaysian internet banking',
    icon: '🇲🇾',
    badge: REDIRECT,
    retryLabel: 'Internet Banking',
  },
  netbanking: {
    name: 'Net Banking',
    desc: 'All major Indian banks',
    icon: '🇮🇳',
    badge: REDIRECT,
    retryLabel: 'Internet Banking',
  },
};

/** Method picker sections, in the prototype's order. */
export const METHOD_SECTIONS: { label: string; methods: CheckoutMethod[] }[] = [
  { label: 'Digital Wallets & UPI', methods: ['paynow', 'upi'] },
  { label: 'Cards', methods: ['cards'] },
  { label: 'Bank Transfer', methods: ['fpx', 'netbanking'] },
];

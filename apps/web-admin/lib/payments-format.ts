import {
  COUNTRY_FLAGS,
  fromMinor,
  type Country,
  type Currency,
  type DeliveryStatus,
  type MerchantStatus,
  type PaymentStatus,
} from '@payvo/schemas';

interface BadgeStyle {
  label: string;
  badge: string;
}

/** Onboarding status pills as in payvo-admin-v3 (`icon` precedes the label in pills). */
export const MERCHANT_STATUS: Record<MerchantStatus, BadgeStyle & { icon: string }> = {
  INVITED: { label: 'Invited', badge: 'b-gray', icon: '📧' },
  EMAIL_OPENED: { label: 'Email Opened', badge: 'b-gray', icon: '📧' },
  IN_PROGRESS: { label: 'In Progress', badge: 'b-amber', icon: '↻' },
  PENDING_REVIEW: { label: 'Pending Review', badge: 'b-violet', icon: '⏳' },
  APPROVED: { label: 'Approved', badge: 'b-green', icon: '✓' },
  REJECTED: { label: 'Rejected', badge: 'b-red', icon: '✕' },
};

export const PAYMENT_STATUS: Record<PaymentStatus, BadgeStyle> = {
  created: { label: 'Created', badge: 'b-gray' },
  pending: { label: 'Pending', badge: 'b-amber' },
  processing: { label: 'Processing', badge: 'b-violet' },
  succeeded: { label: 'Succeeded', badge: 'b-green' },
  failed: { label: 'Failed', badge: 'b-red' },
  canceled: { label: 'Canceled', badge: 'b-gray' },
};

export const DELIVERY_STATUS: Record<DeliveryStatus, BadgeStyle> = {
  pending: { label: 'Retrying', badge: 'b-amber' },
  delivered: { label: 'Delivered', badge: 'b-green' },
  failed: { label: 'Failed', badge: 'b-red' },
};

/** "SGD 1,299.00" from minor units (exact string math, no floats). */
export function formatMoney(minor: number, currency: Currency): string {
  const [int, frac] = fromMinor(minor, currency).split('.');
  const grouped = int!.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${currency} ${frac === undefined ? grouped : `${grouped}.${frac}`}`;
}

/** "🇸🇬 SG" */
export const countryTag = (c: Country) => `${COUNTRY_FLAGS[c]} ${c}`;

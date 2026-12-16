import type { Currency, MandateStatus, PaymentMode, PayoutProviderList, PayoutProviderView, RefundStatus, SettlementStatus } from '@payvo/schemas';

interface BadgeStyle {
  label: string;
  badge: string;
}

export const REFUND_STATUS: Record<RefundStatus, BadgeStyle> = {
  pending: { label: 'Pending', badge: 'b-amber' },
  succeeded: { label: 'Succeeded', badge: 'b-green' },
  failed: { label: 'Failed', badge: 'b-red' },
};

export const SETTLEMENT_STATUS: Record<SettlementStatus, BadgeStyle> = {
  pending: { label: 'To pay', badge: 'b-amber' },
  processing: { label: 'Sending', badge: 'b-violet' },
  paid: { label: 'Paid', badge: 'b-green' },
  failed: { label: 'Failed', badge: 'b-red' },
};

export const MANDATE_STATUS: Record<MandateStatus, BadgeStyle> = {
  pending: { label: 'Awaiting customer', badge: 'b-amber' },
  active: { label: 'Active', badge: 'b-green' },
  failed: { label: 'Failed', badge: 'b-red' },
  canceled: { label: 'Canceled', badge: 'b-gray' },
  expired: { label: 'Expired', badge: 'b-gray' },
};

/** Active providers that can pay a settlement in this mode and currency. */
export const providersFor = (list: PayoutProviderList, mode: PaymentMode, currency: Currency): PayoutProviderView[] =>
  list.data.filter((p) => p.active && p.mode === mode && p.currencies.includes(currency));

/** The provider preselected for this mode and currency, or null for a manual transfer. */
export const defaultProviderId = (list: PayoutProviderList, mode: PaymentMode, currency: Currency): string | null =>
  list.defaults.find((d) => d.mode === mode && d.currency === currency)?.provider?.id ?? null;

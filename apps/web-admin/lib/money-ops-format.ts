import type { MandateStatus, RefundStatus, SettlementStatus } from '@payvo/schemas';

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

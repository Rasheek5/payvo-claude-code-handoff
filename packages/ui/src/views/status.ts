import type { DeliveryStatus, MandateStatus, ProfileChangeStatus, RefundStatus, SettlementStatus } from '@payvo/schemas';

/** Status pills for money operations, shared by the admin panel and the merchant app. */
export interface BadgeStyle {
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

/** The same statuses as a merchant reads them: their payout is scheduled, not "to pay". */
export const MERCHANT_SETTLEMENT_STATUS: Record<SettlementStatus, BadgeStyle> = {
  ...SETTLEMENT_STATUS,
  pending: { label: 'Scheduled', badge: 'b-amber' },
};

/** Outbound webhook deliveries. A pending delivery that has been tried is being retried. */
export const DELIVERY_STATUS: Record<DeliveryStatus, BadgeStyle> = {
  pending: { label: 'Retrying', badge: 'b-amber' },
  delivered: { label: 'Delivered', badge: 'b-green' },
  failed: { label: 'Failed', badge: 'b-red' },
};

export const PROFILE_CHANGE_STATUS: Record<ProfileChangeStatus, BadgeStyle> = {
  pending: { label: 'Waiting for review', badge: 'b-amber' },
  approved: { label: 'Approved', badge: 'b-green' },
  rejected: { label: 'Not approved', badge: 'b-red' },
  withdrawn: { label: 'Withdrawn', badge: 'b-gray' },
};

import { DELIVERY_STATUSES, type DeliveryStatus } from '@payvo/schemas';

/** Webhook delivery filters. A plain module, so server pages can parse them too. */
export type DeliveryFilters = { status?: DeliveryStatus; merchantId?: string; cursor?: string };

/** Filters from /webhooks search params; `merchantId` only means something to staff. */
export function deliveryFilters(search: { status?: string; merchantId?: string; cursor?: string }): DeliveryFilters {
  return {
    status: DELIVERY_STATUSES.find((s) => s === search.status),
    merchantId: search.merchantId || undefined,
    cursor: search.cursor || undefined,
  };
}

/** The filters as an API query string. */
export function deliveryQuery(f: DeliveryFilters): URLSearchParams {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) qs.set(k, v);
  return qs;
}

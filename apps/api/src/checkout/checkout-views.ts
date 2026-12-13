import type { CheckoutSession } from '@payvo/db';
import type { CheckoutMethod, CheckoutSessionView, Country, Currency } from '@payvo/schemas';

/** Hosted page URL for a session. */
export const checkoutUrl = (checkoutAppUrl: string, id: string) => `${checkoutAppUrl.replace(/\/$/, '')}/c/${id}`;

/** Merchant-facing session object (API responses and checkout.session.* webhooks). */
export function toCheckoutSessionView(s: CheckoutSession, checkoutAppUrl: string): CheckoutSessionView {
  return {
    id: s.id,
    object: 'checkout_session',
    mode: s.mode,
    accountId: s.accountId,
    status: s.status,
    url: checkoutUrl(checkoutAppUrl, s.id),
    amount: Number(s.amount),
    currency: s.currency as Currency,
    country: s.country as Country,
    reference: s.reference,
    description: s.description,
    customerEmail: s.customerEmail,
    methods: s.methods.length ? (s.methods as CheckoutMethod[]) : null,
    successUrl: s.successUrl,
    cancelUrl: s.cancelUrl,
    metadata: s.metadata as Record<string, string>,
    paymentId: s.paymentId,
    expiresAt: s.expiresAt.toISOString(),
    completedAt: s.completedAt?.toISOString() ?? null,
    createdAt: s.createdAt.toISOString(),
  };
}

import { MANDATE_AUTHORISATION_DAYS, type WebhookEventType } from '@payvo/schemas';

/** When each webhook is sent. Exhaustive: a new event type does not build until it is described here. */
export const EVENT_DESCRIPTIONS = {
  'payment.in_review': "A risk rule held the payment for review before it reaches a processor. If approved it carries on; if declined, `payment.failed` follows with code `risk_declined`.",
  'payment.processing': 'The customer acted and the processor is confirming (bank transfers can take minutes).',
  'payment.succeeded': 'The money is captured. Fulfil the order now.',
  'payment.failed': 'The payment did not go through. `failure.code` says why; the customer can try again with a new payment.',
  'payment.canceled': 'The processor cancelled the payment (e.g. it was abandoned) and it will not complete.',
  'checkout.session.completed': 'The customer paid on a hosted checkout page. `paymentId` is the payment.',
  'checkout.session.expired': 'The checkout page reached `expiresAt` unpaid and can no longer be used.',
  'refund.created': 'A refund was started, by the API or from the dashboard.',
  'refund.succeeded': 'The processor confirmed the refund. The customer gets the money in a few business days.',
  'refund.failed': 'The processor could not refund. `failure.code` says why; the payment can be refunded again.',
  'mandate.active': 'The customer authorised the mandate with their bank. You can charge it now.',
  'mandate.failed': `The customer or their bank declined, or it was not authorised within ${MANDATE_AUTHORISATION_DAYS} days.`,
  'mandate.canceled': 'The mandate was cancelled by you, the customer or their bank. No more charges.',
  'mandate.expired': 'The mandate passed its `validUntil` date.',
  'settlement.paid': 'A payout reached your bank: amounts are the day’s payments, minus refunds and processor fees.',
} satisfies Record<WebhookEventType, string>;

export const EVENT_GROUPS = ['payment', 'checkout', 'refund', 'mandate', 'settlement'] as const;

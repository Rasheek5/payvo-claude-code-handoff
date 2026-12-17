import type {
  CheckoutSessionView,
  MandateView,
  PaymentList,
  PaymentView,
  PaymentWithAction,
  RefundView,
  SettlementEventData,
  WebhookEventPayload,
  WebhookEventType,
} from '@payvo/schemas';

/**
 * Example objects for the reference. Typed with `satisfies` against the API's own response types:
 * when a field changes, the docs stop building instead of going out of date.
 */

const ACCOUNT = 'acc_7Hq2mWz9Lk';
const CREATED = '2026-12-18T03:14:07.000Z';

export const exampleCheckoutSession = {
  id: 'cs_4fQ9vXbT2mLp8Rk1Yc0N',
  object: 'checkout_session',
  mode: 'test',
  accountId: ACCOUNT,
  status: 'open',
  url: 'https://pay.payvo.io/c/cs_4fQ9vXbT2mLp8Rk1Yc0N',
  amount: 4590,
  currency: 'SGD',
  country: 'SG',
  reference: 'order-1042',
  description: 'Lumen desk lamp',
  customerEmail: 'ada@example.com',
  methods: null,
  successUrl: 'https://shop.example/orders/1042/thanks',
  cancelUrl: 'https://shop.example/cart',
  metadata: { orderId: '1042' },
  paymentId: null,
  expiresAt: '2026-12-18T03:44:07.000Z',
  completedAt: null,
  createdAt: CREATED,
} as const satisfies CheckoutSessionView;

export const examplePayment = {
  id: 'pay_9xKc2Lw8QeR4tY7u',
  object: 'payment',
  mode: 'test',
  accountId: ACCOUNT,
  amount: 4590,
  currency: 'SGD',
  country: 'SG',
  method: 'paynow',
  status: 'pending',
  reference: 'order-1042',
  description: 'Lumen desk lamp',
  customerEmail: 'ada@example.com',
  returnUrl: 'https://shop.example/orders/1042',
  metadata: { orderId: '1042' },
  processor: 'stripe',
  failure: null,
  checkoutSessionId: null,
  mandateId: null,
  amountRefunded: 0,
  createdAt: CREATED,
  updatedAt: CREATED,
  nextAction: { type: 'qr', imageUrl: 'https://qr.stripe.com/test_YWNjdF8xUHZ5', data: '00020101021226490009SG.PAYNOW010120213202612180001' },
} as const satisfies PaymentWithAction;

export const exampleSucceededPayment = {
  ...examplePayment,
  status: 'succeeded',
  updatedAt: '2026-12-18T03:15:41.000Z',
  nextAction: null,
} as const satisfies PaymentWithAction;

/** A payment as lists and simulate return it: without `nextAction`. */
const { nextAction: _, ...listedPayment } = exampleSucceededPayment;
export const exampleListedPayment = listedPayment satisfies PaymentView;

export const examplePaymentList = { object: 'list', data: [exampleListedPayment], hasMore: false } as const satisfies PaymentList;

export const exampleRefund = {
  id: 'rf_3NcV8bQ1zK6mT0pW',
  object: 'refund',
  mode: 'test',
  accountId: ACCOUNT,
  paymentId: examplePayment.id,
  amount: 1500,
  currency: 'SGD',
  status: 'pending',
  reason: 'requested_by_customer',
  note: null,
  metadata: {},
  failure: null,
  createdAt: '2026-12-19T08:02:55.000Z',
  updatedAt: '2026-12-19T08:02:55.000Z',
} as const satisfies RefundView;

export const exampleMandate = {
  id: 'mdt_6TgH2pL9vC4xQ8sZ',
  object: 'mandate',
  mode: 'test',
  accountId: ACCOUNT,
  method: 'egiro',
  status: 'pending',
  currency: 'SGD',
  maxAmount: 50000,
  frequency: 'monthly',
  reference: 'sub-77',
  description: 'Lumen Plus membership',
  customerEmail: 'ada@example.com',
  customerName: 'Ada Tan',
  validUntil: null,
  url: 'https://pay.payvo.io/m/mdt_6TgH2pL9vC4xQ8sZ',
  returnUrl: 'https://shop.example/account',
  metadata: {},
  processor: 'simulator',
  failure: null,
  createdAt: CREATED,
  activatedAt: null,
  canceledAt: null,
} as const satisfies MandateView;

export const exampleSettlement = {
  id: 'stl_2Vb7nK4qR9wE1yHx',
  object: 'settlement',
  mode: 'live',
  currency: 'SGD',
  status: 'paid',
  cutoffDate: '2026-12-16',
  gross: 1284500,
  refunds: 1500,
  fees: 37440,
  net: 1245560,
  paymentCount: 214,
  refundCount: 1,
  paidAt: '2026-12-18T02:00:00.000Z',
  paidReference: 'DBS-FT-20261218-0042',
} as const satisfies SettlementEventData;

/** The `data` each event carries. */
export const EVENT_DATA = {
  payment: exampleListedPayment,
  checkout: { ...exampleCheckoutSession, status: 'complete', paymentId: examplePayment.id, completedAt: '2026-12-18T03:15:41.000Z' },
  refund: { ...exampleRefund, status: 'succeeded' },
  mandate: { ...exampleMandate, status: 'active', activatedAt: '2026-12-18T03:20:12.000Z' },
  settlement: exampleSettlement,
} as const;

/** The object's status when each event is sent (the event name says it, except these). */
const STATUS_FOR: Partial<Record<WebhookEventType, string>> = {
  'checkout.session.completed': 'complete',
  'checkout.session.expired': 'expired',
  'refund.created': 'pending',
  'settlement.paid': 'paid',
};

/** An example event of a type, its `data` in the state that event reports. */
export function exampleEvent(type: WebhookEventType): WebhookEventPayload {
  const kind = type.split('.')[0] as keyof typeof EVENT_DATA;
  const status = STATUS_FOR[type] ?? type.split('.').at(-1)!;
  return { id: 'evt_5Rm1xQ7cV3nB8kLp', object: 'event', type, mode: 'test', createdAt: '2026-12-18T03:15:42.000Z', data: { ...EVENT_DATA[kind], status } };
}

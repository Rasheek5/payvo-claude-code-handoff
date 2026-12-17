import {
  cancelMandateSchema,
  createCheckoutSessionSchema,
  createMandateSchema,
  createPaymentSchema,
  createRefundSchema,
  MANDATE_AUTHORISATION_DAYS,
  mandateListQuerySchema,
  paymentListQuerySchema,
  refundListQuerySchema,
  simulateOutcomeSchema,
  type CheckoutSessionView,
  type MandateView,
  type MerchantKeyScope,
  type PaymentWithAction,
  type RefundView,
} from '@payvo/schemas';
import type { ZodType } from 'zod';
import { exampleCheckoutSession, exampleListedPayment, exampleMandate, examplePayment, examplePaymentList, exampleRefund, exampleSucceededPayment } from './examples';
import type { SampleRequest } from './samples';

/**
 * The public API (/v1), described once: the reference pages and openapi.json are both built from
 * this. Request fields come from the API's own zod schemas; examples and object fields are
 * type-checked against its response types.
 */

export interface ErrorCase {
  status: number;
  code: string;
  when: string;
}

export interface Endpoint {
  /** Anchor and OpenAPI operationId. */
  id: string;
  title: string;
  method: 'GET' | 'POST';
  /** OpenAPI style: /v1/payments/{id}. */
  path: string;
  scope: MerchantKeyScope;
  description: string;
  idempotent?: boolean;
  pathParams?: { name: string; description: string }[];
  query?: ZodType;
  body?: ZodType;
  /** Rules across fields that a field table can't show. */
  rules?: string[];
  sample: SampleRequest;
  response: { status: number; example: unknown };
  errors: ErrorCase[];
}

export interface Resource {
  slug: 'checkout-sessions' | 'payments' | 'refunds' | 'mandates';
  title: string;
  intro: string;
  object: { name: string; fields: Record<string, string>; example: unknown };
  endpoints: Endpoint[];
}

/** Errors any /v1 call can return. */
export const COMMON_ERRORS: ErrorCase[] = [
  { status: 400, code: 'VALIDATION_FAILED', when: 'A field is missing or invalid. `issues` lists each problem with its `path`.' },
  { status: 401, code: 'INVALID_API_KEY', when: 'The key is missing, wrong or revoked, or a live key of a business that is not approved.' },
  { status: 403, code: 'API_KEY_SCOPE', when: "The key's permissions don't include this action (e.g. a read-only key creating a payment)." },
  { status: 403, code: 'IP_NOT_ALLOWED', when: "The request came from an address outside the key's allowed IPs." },
  { status: 429, code: 'RATE_LIMITED', when: 'Too many requests. Wait for the `Retry-After` seconds.' },
  { status: 503, code: 'MAINTENANCE', when: 'Payvo has paused payment processing for maintenance (creating things only; reads still work).' },
];

const IDEMPOTENCY: ErrorCase = { status: 422, code: 'IDEMPOTENCY_MISMATCH', when: 'This Idempotency-Key was already used with a different body.' };
const NOT_FOUND = (what: string): ErrorCase => ({ status: 404, code: 'NOT_FOUND', when: `No ${what} with this id for this key's account and mode.` });
const ID_PARAM = (what: string) => [{ name: 'id', description: `The ${what} id.` }];

/** Shared by every object that belongs to a sub-account and mode. */
const OWNER_FIELDS = {
  mode: '`test` or `live`: the mode of the key that created it. Each mode only sees its own objects.',
  accountId: 'The sub-account it belongs to (`acc_…`), from the key.',
} as const;

const CHECKOUT_FIELDS = {
  id: 'Unique id, `cs_…`.',
  object: 'Always `checkout_session`.',
  ...OWNER_FIELDS,
  status: '`open` until paid (`complete`) or past `expiresAt` (`expired`).',
  url: 'Send the customer here: the hosted payment page.',
  amount: 'Amount in minor units.',
  currency: 'Three-letter currency code.',
  country: "The customer's country.",
  reference: 'Your reference.',
  description: 'Shown on the page, or null.',
  customerEmail: "The customer's email, or null.",
  methods: 'The methods offered, or null for every method in the country.',
  successUrl: 'Where the customer goes after paying.',
  cancelUrl: 'Where the customer goes if they cancel.',
  metadata: 'Your key-value pairs.',
  paymentId: 'The payment that completed the session, or null.',
  expiresAt: 'When the page stops accepting payments.',
  completedAt: 'When it was paid, or null.',
  createdAt: 'When it was created (ISO 8601, UTC).',
} satisfies Record<keyof CheckoutSessionView, string>;

const PAYMENT_FIELDS = {
  id: 'Unique id, `pay_…`.',
  object: 'Always `payment`.',
  ...OWNER_FIELDS,
  amount: 'Amount in minor units.',
  currency: 'Three-letter currency code.',
  country: "The customer's country.",
  method: 'The payment method.',
  status: '`created`, `in_review`, `pending`, `processing`, then `succeeded`, `failed` or `canceled` (final).',
  reference: 'Your reference.',
  description: 'What it was for, or null.',
  customerEmail: "The customer's email, or null.",
  returnUrl: 'Where redirect methods send the customer back, or null.',
  metadata: 'Your key-value pairs.',
  processor: 'Who processed it, e.g. `stripe`, or null before it is routed.',
  failure: 'Why it failed: `{code, message}`, or null.',
  checkoutSessionId: 'The hosted checkout session it was made in, or null.',
  mandateId: 'The mandate it charged (eGIRO, NACH), or null.',
  amountRefunded: 'Minor units refunded so far, counting pending refunds.',
  createdAt: 'When it was created (ISO 8601, UTC).',
  updatedAt: 'When it last changed.',
  nextAction:
    'What the customer must do while the payment is `pending`, for your own payment page: `stripe_card`, `razorpay`, `qr`, `redirect` or (test mode) `simulator`. Null otherwise. Only on create and retrieve; see the Direct payments guide.',
} satisfies Record<keyof PaymentWithAction, string>;

const REFUND_FIELDS = {
  id: 'Unique id, `rf_…`.',
  object: 'Always `refund`.',
  ...OWNER_FIELDS,
  paymentId: 'The payment refunded.',
  amount: 'Amount in minor units.',
  currency: "The payment's currency.",
  status: '`pending`, then `succeeded` or `failed`.',
  reason: '`requested_by_customer`, `duplicate`, `fraudulent` or `other`.',
  note: 'Your internal note, or null.',
  metadata: 'Your key-value pairs.',
  failure: 'Why it failed: `{code, message}`, or null.',
  createdAt: 'When it was created (ISO 8601, UTC).',
  updatedAt: 'When it last changed.',
} satisfies Record<keyof RefundView, string>;

const MANDATE_FIELDS = {
  id: 'Unique id, `mdt_…`.',
  object: 'Always `mandate`.',
  ...OWNER_FIELDS,
  method: '`egiro` or `nach`.',
  status: '`pending` until the customer authorises (`active`), or `failed`, `canceled`, `expired`.',
  currency: 'SGD (eGIRO) or INR (NACH).',
  maxAmount: 'The largest single charge, in minor units.',
  frequency: '`as_presented`, `weekly`, `monthly` or `yearly`.',
  reference: 'Your reference.',
  description: 'Shown to the customer, or null.',
  customerEmail: "The customer's email; null if their data was erased after the mandate ended.",
  customerName: "The account holder's name, or null.",
  validUntil: 'Last day charges are allowed, or null.',
  url: 'Send the customer here to authorise with their bank.',
  returnUrl: 'Where the authorisation page sends the customer, or null.',
  metadata: 'Your key-value pairs.',
  processor: 'Who processes it, or null.',
  failure: 'Why it failed: `{code, message}`, or null.',
  createdAt: 'When it was created (ISO 8601, UTC).',
  activatedAt: 'When the customer authorised it, or null.',
  canceledAt: 'When it was cancelled, or null.',
} satisfies Record<keyof MandateView, string>;

export const RESOURCES: Resource[] = [
  {
    slug: 'checkout-sessions',
    title: 'Checkout sessions',
    intro: 'A hosted payment page on pay.payvo.io. The simplest integration: create a session, redirect the customer to its `url`, and wait for the `checkout.session.completed` webhook.',
    object: { name: 'The checkout session object', fields: CHECKOUT_FIELDS, example: exampleCheckoutSession },
    endpoints: [
      {
        id: 'create-checkout-session',
        title: 'Create a checkout session',
        method: 'POST',
        path: '/v1/checkout/sessions',
        scope: 'checkout:write',
        idempotent: true,
        description: 'Creates a payment page for one amount. The page shows the methods available in `country`, or only `methods`.',
        body: createCheckoutSessionSchema,
        rules: ['Every entry in `methods` must be offered in `country`.'],
        sample: {
          method: 'POST',
          path: '/v1/checkout/sessions',
          idempotent: true,
          body: { amount: 4590, currency: 'SGD', country: 'SG', reference: 'order-1042', successUrl: 'https://shop.example/orders/1042/thanks', cancelUrl: 'https://shop.example/cart' },
        },
        response: { status: 201, example: exampleCheckoutSession },
        errors: [IDEMPOTENCY],
      },
      {
        id: 'get-checkout-session',
        title: 'Retrieve a checkout session',
        method: 'GET',
        path: '/v1/checkout/sessions/{id}',
        scope: 'checkout:read',
        description: 'Returns a session, e.g. to check its status when the customer comes back to your `successUrl`.',
        pathParams: ID_PARAM('checkout session'),
        sample: { method: 'GET', path: `/v1/checkout/sessions/${exampleCheckoutSession.id}` },
        response: { status: 200, example: exampleCheckoutSession },
        errors: [NOT_FOUND('checkout session')],
      },
    ],
  },
  {
    slug: 'payments',
    title: 'Payments',
    intro:
      'A payment Payvo routes to the best local processor. Hosted checkout creates them for you; create one directly to charge an eGIRO or NACH mandate, or to take a payment on a page you build yourself.',
    object: { name: 'The payment object', fields: PAYMENT_FIELDS, example: exampleSucceededPayment },
    endpoints: [
      {
        id: 'create-payment',
        title: 'Create a payment',
        method: 'POST',
        path: '/v1/payments',
        scope: 'payments:write',
        idempotent: true,
        description:
          'Routes the payment to a processor for the method and country, falling back to the next processor if one is down. While it waits for the customer, `nextAction` says what your page must do. A checkout session does all of that for you.',
        body: createPaymentSchema,
        rules: [
          '`method` must be offered in `country`.',
          '`egiro` and `nach` need a `mandateId`; other methods take none.',
          '`fpx` and `netbanking` need a `bank` and a `returnUrl`; other methods take no `bank`.',
          'Unknown fields are refused, so card numbers can never be sent by mistake.',
        ],
        sample: {
          method: 'POST',
          path: '/v1/payments',
          idempotent: true,
          body: { amount: 4590, currency: 'SGD', country: 'SG', method: 'paynow', reference: 'order-1042', customerEmail: 'ada@example.com', metadata: { orderId: '1042' } },
        },
        response: { status: 201, example: examplePayment },
        errors: [
          IDEMPOTENCY,
          { status: 422, code: 'ROUTE_UNAVAILABLE', when: 'The method is not available for this country and currency right now. Nothing was created.' },
          { status: 422, code: 'MANDATE_UNUSABLE', when: 'The mandate is not active, has expired, or the amount is above its `maxAmount`.' },
        ],
      },
      {
        id: 'get-payment',
        title: 'Retrieve a payment',
        method: 'GET',
        path: '/v1/payments/{id}',
        scope: 'payments:read',
        description: 'Returns a payment, with `nextAction` while it waits for the customer.',
        pathParams: ID_PARAM('payment'),
        sample: { method: 'GET', path: `/v1/payments/${examplePayment.id}` },
        response: { status: 200, example: exampleSucceededPayment },
        errors: [NOT_FOUND('payment')],
      },
      {
        id: 'simulate-payment',
        title: 'Simulate the customer (test mode)',
        method: 'POST',
        path: '/v1/payments/{id}/simulate',
        scope: 'payments:write',
        description:
          "Test mode: for a payment whose `nextAction` is `simulator` (Payvo's test processor), record what the customer did, as your page would after they pay. Payvo then sends the webhooks a real payment would.",
        pathParams: ID_PARAM('payment'),
        body: simulateOutcomeSchema,
        sample: { method: 'POST', path: `/v1/payments/${examplePayment.id}/simulate`, body: { outcome: 'succeed' } },
        response: { status: 200, example: exampleListedPayment },
        errors: [NOT_FOUND('payment'), { status: 409, code: 'INVALID_STATE', when: 'The payment is not on the test processor, or is no longer `pending`.' }],
      },
      {
        id: 'list-payments',
        title: 'List payments',
        method: 'GET',
        path: '/v1/payments',
        scope: 'payments:read',
        description: 'Payments newest first. Page with `startingAfter` set to the last id while `hasMore` is true.',
        query: paymentListQuerySchema,
        sample: { method: 'GET', path: '/v1/payments', query: { limit: '25', status: 'succeeded' } },
        response: { status: 200, example: examplePaymentList },
        errors: [],
      },
    ],
  },
  {
    slug: 'refunds',
    title: 'Refunds',
    intro: 'Refund a succeeded payment in full or in part, as many times as you like up to the amount paid. The refund goes to the processor at once; there is no approval step.',
    object: { name: 'The refund object', fields: REFUND_FIELDS, example: exampleRefund },
    endpoints: [
      {
        id: 'create-refund',
        title: 'Create a refund',
        method: 'POST',
        path: '/v1/refunds',
        scope: 'refunds:write',
        idempotent: true,
        description: 'Starts a refund. It is `pending` until the processor confirms it: watch for `refund.succeeded` or `refund.failed`.',
        body: createRefundSchema,
        sample: { method: 'POST', path: '/v1/refunds', idempotent: true, body: { paymentId: examplePayment.id, amount: 1500, reason: 'requested_by_customer' } },
        response: { status: 201, example: exampleRefund },
        errors: [
          IDEMPOTENCY,
          NOT_FOUND('payment'),
          { status: 409, code: 'REFUND_NOT_ALLOWED', when: 'The payment has not succeeded, or is already fully refunded.' },
          { status: 422, code: 'REFUND_TOO_LARGE', when: 'More than what is left to refund. The message says how much is left.' },
        ],
      },
      {
        id: 'get-refund',
        title: 'Retrieve a refund',
        method: 'GET',
        path: '/v1/refunds/{id}',
        scope: 'refunds:read',
        description: 'Returns a refund.',
        pathParams: ID_PARAM('refund'),
        sample: { method: 'GET', path: `/v1/refunds/${exampleRefund.id}` },
        response: { status: 200, example: exampleRefund },
        errors: [NOT_FOUND('refund')],
      },
      {
        id: 'list-refunds',
        title: 'List refunds',
        method: 'GET',
        path: '/v1/refunds',
        scope: 'refunds:read',
        description: "Refunds newest first, optionally only one payment's.",
        query: refundListQuerySchema,
        sample: { method: 'GET', path: '/v1/refunds', query: { paymentId: examplePayment.id } },
        response: { status: 200, example: { object: 'list', data: [exampleRefund], hasMore: false } },
        errors: [],
      },
    ],
  },
  {
    slug: 'mandates',
    title: 'Mandates',
    intro: "Direct debit authorisations: eGIRO in Singapore and NACH in India. Create a mandate, send the customer to its `url` to approve it with their bank, then charge it with Create a payment and `mandateId`.",
    object: { name: 'The mandate object', fields: MANDATE_FIELDS, example: exampleMandate },
    endpoints: [
      {
        id: 'create-mandate',
        title: 'Create a mandate',
        method: 'POST',
        path: '/v1/mandates',
        scope: 'mandates:write',
        idempotent: true,
        description: `Creates a mandate waiting for the customer. They have ${MANDATE_AUTHORISATION_DAYS} days to authorise it at \`url\`, or it fails.`,
        body: createMandateSchema,
        rules: ['eGIRO mandates are in SGD and NACH mandates in INR.'],
        sample: {
          method: 'POST',
          path: '/v1/mandates',
          idempotent: true,
          body: { method: 'egiro', currency: 'SGD', maxAmount: 50000, frequency: 'monthly', reference: 'sub-77', customerEmail: 'ada@example.com', customerName: 'Ada Tan', returnUrl: 'https://shop.example/account' },
        },
        response: { status: 201, example: exampleMandate },
        errors: [IDEMPOTENCY, { status: 422, code: 'ROUTE_UNAVAILABLE', when: 'This mandate type is not available right now.' }],
      },
      {
        id: 'get-mandate',
        title: 'Retrieve a mandate',
        method: 'GET',
        path: '/v1/mandates/{id}',
        scope: 'mandates:read',
        description: 'Returns a mandate.',
        pathParams: ID_PARAM('mandate'),
        sample: { method: 'GET', path: `/v1/mandates/${exampleMandate.id}` },
        response: { status: 200, example: exampleMandate },
        errors: [NOT_FOUND('mandate')],
      },
      {
        id: 'list-mandates',
        title: 'List mandates',
        method: 'GET',
        path: '/v1/mandates',
        scope: 'mandates:read',
        description: 'Mandates newest first.',
        query: mandateListQuerySchema,
        sample: { method: 'GET', path: '/v1/mandates', query: { status: 'active' } },
        response: { status: 200, example: { object: 'list', data: [{ ...exampleMandate, status: 'active' }], hasMore: false } },
        errors: [],
      },
      {
        id: 'cancel-mandate',
        title: 'Cancel a mandate',
        method: 'POST',
        path: '/v1/mandates/{id}/cancel',
        scope: 'mandates:write',
        description: 'Stops future charges. Charges already made are not affected.',
        pathParams: ID_PARAM('mandate'),
        body: cancelMandateSchema,
        sample: { method: 'POST', path: `/v1/mandates/${exampleMandate.id}/cancel`, body: { reason: 'Customer closed their account' } },
        response: { status: 200, example: { ...exampleMandate, status: 'canceled', canceledAt: '2026-12-20T10:00:00.000Z' } },
        errors: [NOT_FOUND('mandate'), { status: 409, code: 'INVALID_STATE', when: 'The mandate has already ended.' }],
      },
    ],
  },
];

export const resourceBySlug = (slug: string) => RESOURCES.find((r) => r.slug === slug);

import { z } from 'zod';
import { paymentModeSchema, type PaymentMode } from './payments.js';

/** Events Payvo sends to merchant webhook endpoints. */
export const WEBHOOK_EVENT_TYPES = [
  'payment.in_review',
  'payment.processing',
  'payment.succeeded',
  'payment.failed',
  'payment.canceled',
  'checkout.session.completed',
  'checkout.session.expired',
  'refund.created',
  'refund.succeeded',
  'refund.failed',
  'mandate.active',
  'mandate.failed',
  'mandate.canceled',
  'mandate.expired',
  'settlement.paid',
] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

/** Seconds after the previous attempt; one entry per retry. After the last, the delivery is failed. */
export const WEBHOOK_RETRY_SCHEDULE_SECONDS = [60, 300, 1800, 7200, 21600, 43200, 86400] as const;

export const webhookEndpointCreateSchema = z.object({
  url: z.url({ protocol: /^https?$/ }).max(2000),
  mode: paymentModeSchema,
  events: z.array(z.enum(WEBHOOK_EVENT_TYPES)).min(1, 'Choose at least one event').transform((e) => [...new Set(e)]),
  description: z.string().trim().max(200).optional().transform((v) => v || null),
});
export type WebhookEndpointCreate = z.input<typeof webhookEndpointCreateSchema>;

export const webhookEndpointUpdateSchema = z.object({ enabled: z.boolean() });

export interface WebhookEndpointView {
  id: string;
  url: string;
  mode: PaymentMode;
  events: WebhookEventType[];
  description: string | null;
  enabled: boolean;
  /** "whsec_…a1B2" — the signing secret is shown once, at creation. */
  maskedSecret: string;
  createdAt: string;
}

export interface WebhookEndpointCreated {
  endpoint: WebhookEndpointView;
  secret: string;
}

export const DELIVERY_STATUSES = ['pending', 'delivered', 'failed'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const deliveryQuerySchema = z.object({
  status: z.enum(DELIVERY_STATUSES).optional(),
  merchantId: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(64).optional(),
});
export type DeliveryQuery = z.infer<typeof deliveryQuerySchema>;

export interface DeliveryView {
  id: string;
  eventId: string;
  eventType: WebhookEventType;
  mode: PaymentMode;
  merchant: { id: string; legalName: string };
  endpointUrl: string;
  status: DeliveryStatus;
  attempts: number;
  lastStatusCode: number | null;
  lastError: string | null;
  nextAttemptAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
}

export interface DeliveryPage {
  data: DeliveryView[];
  nextCursor: string | null;
}

/** Body Payvo POSTs to merchant endpoints. Verify `Payvo-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "t.body">`. */
export interface WebhookEventPayload<T = unknown> {
  id: string;
  object: 'event';
  type: WebhookEventType;
  mode: PaymentMode;
  createdAt: string;
  data: T;
}

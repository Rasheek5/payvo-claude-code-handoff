import { z } from 'zod';
import { emailSchema } from './auth.js';
import type { CheckoutSessionView, CreateCheckoutSession, SimulateOutcome } from './checkout.js';
import { currencySchema } from './money.js';
import { WEBHOOK_EVENT_TYPES, type WebhookEventType } from './webhooks.js';

/**
 * Merchant panel → Dev Sandbox. Everything here runs in test mode on Payvo's test processor:
 * no real money moves and no live endpoint receives anything.
 */

/** Creates a test-mode hosted checkout, as POST /v1/checkout/sessions would with a test key. */
export const sandboxCheckoutSchema = z
  .object({
    accountId: z.string().min(1).max(60),
    amount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    currency: currencySchema,
    reference: z.string().trim().min(1).max(100),
    description: z.string().trim().max(500).optional(),
    customerEmail: emailSchema.optional(),
  })
  .strict();
export type SandboxCheckoutInput = z.infer<typeof sandboxCheckoutSchema>;

export interface SandboxCheckout {
  session: CheckoutSessionView;
  /** The same call as an API request, for the code sample. */
  request: { method: 'POST'; url: string; body: CreateCheckoutSession };
}

/** Sends one event to one test endpoint, built from the merchant's latest test object of its kind. */
export const sandboxWebhookSchema = z.object({ endpointId: z.string().min(1).max(60), type: z.enum(WEBHOOK_EVENT_TYPES) }).strict();
export type SandboxWebhookInput = z.infer<typeof sandboxWebhookSchema>;

export interface SandboxWebhookResult {
  eventId: string;
  type: WebhookEventType;
  endpointUrl: string;
  payload: unknown;
}

/** Shown in the sandbox's testing guide; the test processor and payout adapter follow them. */
export const SANDBOX_TIPS = [
  'Test API keys start with pvsk_test_. They only create test payments, which never reach a real vendor.',
  'On a test checkout, the page lets you choose the outcome: succeed, fail, or stay pending.',
  'Risk rules (Payvo’s and yours) run on test payments too, so held payments appear in Confirmations.',
  'Webhooks go only to endpoints in the same mode: add a test-mode endpoint to receive test events.',
  'Test payouts to a bank account number ending in 0000 bounce, so you can see a failed payout.',
] as const;

/**
 * Payvo test processor cards. Only these numbers are accepted, so a real card number typed by
 * mistake is refused in the browser; card numbers are never sent anywhere, only the outcome.
 */
export const TEST_CARDS: Record<
  string,
  { label: string; threeDS: boolean; outcome: SimulateOutcome }
> = {
  '4242424242424242': { label: 'Succeeds', threeDS: false, outcome: { outcome: 'succeed' } },
  '4000002760003184': {
    label: 'Asks for 3-D Secure, then succeeds',
    threeDS: true,
    outcome: { outcome: 'succeed' },
  },
  '4000000000000002': {
    label: 'Declined',
    threeDS: false,
    outcome: { outcome: 'fail', failureCode: 'card_declined' },
  },
  '4000000000009995': {
    label: 'Insufficient funds',
    threeDS: false,
    outcome: { outcome: 'fail', failureCode: 'insufficient_funds' },
  },
};

/** UPI ids starting with "fail" are declined by the test processor. */
export const upiOutcome = (vpa: string): SimulateOutcome =>
  vpa.toLowerCase().startsWith('fail')
    ? { outcome: 'fail', failureCode: 'upi_declined' }
    : { outcome: 'succeed' };

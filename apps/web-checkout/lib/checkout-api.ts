import type {
  PublicCheckoutView,
  SimulateOutcome,
  StartCheckoutPaymentResult,
  CheckoutMethod,
} from '@payvo/schemas';
import { api } from '@payvo/ui/auth';

/** The hosted page's calls (same-origin /api proxy). The session id is the only credential. */
const base = (id: string) => `/checkout/sessions/${encodeURIComponent(id)}`;

export const checkoutApi = {
  get: (id: string) => api<PublicCheckoutView>('GET', base(id)),
  start: (id: string, body: { method: CheckoutMethod; attemptKey: string; bank?: string }) =>
    api<StartCheckoutPaymentResult>('POST', `${base(id)}/payments`, body),
  sync: (id: string, paymentId: string) =>
    api<PublicCheckoutView>('POST', `${base(id)}/payments/${encodeURIComponent(paymentId)}/sync`),
  simulate: (id: string, paymentId: string, body: SimulateOutcome) =>
    api<PublicCheckoutView>(
      'POST',
      `${base(id)}/payments/${encodeURIComponent(paymentId)}/simulate`,
      body,
    ),
};

/** Per-attempt idempotency key: a refresh or double click reuses it, a retry gets a new one. */
export const newAttemptKey = () => crypto.randomUUID().replace(/-/g, '');

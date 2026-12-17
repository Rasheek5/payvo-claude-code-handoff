import { CHECKOUT_ERROR_CODES, type CheckoutErrorCode, type CheckoutResult } from './types';

/** The native SDKs' result map (CheckoutResult.toMap() on Android, .dictionary on iOS). */
export interface WireResult {
  status?: unknown;
  sessionId?: unknown;
  paymentId?: unknown;
  errorCode?: unknown;
  errorMessage?: unknown;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

export const failure = (sessionId: string | null, code: CheckoutErrorCode, message: string): CheckoutResult => ({
  status: 'failed',
  sessionId,
  error: { code, message },
});

/** The native result as a typed one. Anything malformed is `failed`, never a guess. */
export function fromWire(wire: WireResult | null | undefined): CheckoutResult {
  const sessionId = str(wire?.sessionId);
  const paymentId = str(wire?.paymentId);
  const malformed = failure(sessionId, 'unexpected_response', 'The Payvo SDK returned an unexpected result.');
  switch (wire?.status) {
    case 'completed':
    case 'processing':
      return sessionId && paymentId ? { status: wire.status, sessionId, paymentId } : malformed;
    case 'canceled':
    case 'expired':
      return sessionId ? { status: wire.status, sessionId } : malformed;
    case 'failed': {
      const code = CHECKOUT_ERROR_CODES.find((c) => c === wire.errorCode) ?? 'unexpected_response';
      return failure(sessionId, code, str(wire.errorMessage) ?? 'Checkout failed.');
    }
    default:
      return malformed;
  }
}

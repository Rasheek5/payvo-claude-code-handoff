import { describe, expect, it } from 'vitest';
import { PAYMENT_STATUSES, canTransition, createPaymentSchema } from './payments.js';

describe('payment state machine', () => {
  it('never leaves a final state', () => {
    for (const to of PAYMENT_STATUSES) {
      expect(canTransition('succeeded', to)).toBe(false);
      expect(canTransition('failed', to)).toBe(false);
      expect(canTransition('canceled', to)).toBe(false);
    }
  });
  it('allows the normal lifecycle', () => {
    expect(canTransition('created', 'pending')).toBe(true);
    expect(canTransition('pending', 'processing')).toBe(true);
    expect(canTransition('processing', 'succeeded')).toBe(true);
    expect(canTransition('pending', 'succeeded')).toBe(true);
    expect(canTransition('processing', 'pending')).toBe(false);
    expect(canTransition('created', 'succeeded')).toBe(true);
    expect(canTransition('created', 'canceled')).toBe(false);
  });
});

describe('createPaymentSchema', () => {
  const base = { amount: 1050, currency: 'SGD', country: 'SG', method: 'paynow', reference: 'order-1' };
  it('accepts a minimal payment', () => expect(createPaymentSchema.safeParse(base).success).toBe(true));
  it('rejects methods outside the country, unknown fields, non-integer amounts and bulky metadata', () => {
    expect(createPaymentSchema.safeParse({ ...base, method: 'upi' }).success).toBe(false);
    expect(createPaymentSchema.safeParse({ ...base, cardNumber: '4242' }).success).toBe(false);
    expect(createPaymentSchema.safeParse({ ...base, amount: 10.5 }).success).toBe(false);
    expect(createPaymentSchema.safeParse({ ...base, amount: 0 }).success).toBe(false);
    const metadata = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`k${i}`, 'v']));
    expect(createPaymentSchema.safeParse({ ...base, metadata }).success).toBe(false);
  });
});

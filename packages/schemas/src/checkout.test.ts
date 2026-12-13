import { describe, expect, it } from 'vitest';
import { createCheckoutSessionSchema, startCheckoutPaymentSchema } from './checkout.js';
import { formatAmount, formatMoney } from './money.js';

const base = { amount: 124_800, currency: 'SGD', country: 'SG', reference: 'ORD-1', successUrl: 'https://shop.example/ok', cancelUrl: 'https://shop.example/cart' };

describe('createCheckoutSessionSchema', () => {
  it('defaults the expiry to 30 minutes', () => {
    expect(createCheckoutSessionSchema.parse(base).expiresInMinutes).toBe(30);
  });

  it('only allows checkout methods offered in the country', () => {
    expect(createCheckoutSessionSchema.safeParse({ ...base, methods: ['cards', 'paynow'] }).success).toBe(true);
    expect(createCheckoutSessionSchema.safeParse({ ...base, methods: ['upi'] }).success).toBe(false);
    // Mandates are not taken in hosted checkout yet.
    expect(createCheckoutSessionSchema.safeParse({ ...base, methods: ['egiro'] }).success).toBe(false);
  });

  it('requires http(s) return URLs and rejects unknown fields', () => {
    expect(createCheckoutSessionSchema.safeParse({ ...base, successUrl: 'javascript:alert(1)' }).success).toBe(false);
    expect(createCheckoutSessionSchema.safeParse({ ...base, cancelUrl: 'ftp://shop.example' }).success).toBe(false);
    expect(createCheckoutSessionSchema.safeParse({ ...base, merchantId: 'x' }).success).toBe(false);
  });
});

describe('startCheckoutPaymentSchema', () => {
  it('needs a well-formed attempt key', () => {
    expect(startCheckoutPaymentSchema.safeParse({ method: 'cards', attemptKey: 'abcdef12' }).success).toBe(true);
    expect(startCheckoutPaymentSchema.safeParse({ method: 'cards', attemptKey: 'short' }).success).toBe(false);
    expect(startCheckoutPaymentSchema.safeParse({ method: 'cards', attemptKey: 'has spaces in it' }).success).toBe(false);
  });
});

describe('formatAmount / formatMoney', () => {
  it('groups thousands without floating point', () => {
    expect(formatAmount(124_800, 'SGD')).toBe('1,248.00');
    expect(formatAmount(5, 'SGD')).toBe('0.05');
    expect(formatAmount(1_234_567, 'VND')).toBe('1,234,567');
    expect(formatMoney(9_007_199_254_740_991, 'INR')).toBe('INR 90,071,992,547,409.91');
  });
});

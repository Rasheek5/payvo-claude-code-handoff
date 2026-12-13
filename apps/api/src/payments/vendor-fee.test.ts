import { describe, expect, it } from 'vitest';
import { computeVendorFee } from './vendor-fee.js';

describe('computeVendorFee', () => {
  it('adds percent and same-currency fixed parts', () => {
    // 2.9% of SGD 100.00 = 290 + 30 fixed
    expect(computeVendorFee(10_000n, 'SGD', { percent: '2.9000', fixedMinor: 30n, currency: 'SGD' })).toEqual({
      vendorFee: 320n,
      vendorFeeCurrency: 'SGD',
      vendorFeeRate: '2.9000',
      vendorFeeFixed: 30n,
      vendorFeeFixedCurrency: 'SGD',
    });
  });

  it('rounds half up in minor units', () => {
    // 2.5% of 1 050 = 26.25 -> 26 ; 2.5% of 1 060 = 26.5 -> 27
    expect(computeVendorFee(1050n, 'SGD', { percent: '2.5', fixedMinor: 0n, currency: 'SGD' }).vendorFee).toBe(26n);
    expect(computeVendorFee(1060n, 'SGD', { percent: '2.5', fixedMinor: 0n, currency: 'SGD' }).vendorFee).toBe(27n);
  });

  it('keeps a fixed fee in another currency separate', () => {
    const s = computeVendorFee(100_000n, 'INR', { percent: '2', fixedMinor: 30n, currency: 'USD' });
    expect(s.vendorFee).toBe(2000n);
    expect([s.vendorFeeFixed, s.vendorFeeFixedCurrency]).toEqual([30n, 'USD']);
  });

  it('is exact for large amounts and 4-decimal rates', () => {
    const s = computeVendorFee(9_007_199_254_740_991n, 'VND', { percent: '0.0001', fixedMinor: 0n, currency: 'VND' });
    expect(s.vendorFee).toBe(9_007_199_255n); // 0.000001 x amount = 9 007 199 254.74 -> rounded half up
  });
});

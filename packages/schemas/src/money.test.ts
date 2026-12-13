import { describe, expect, it } from 'vitest';
import { fromMinor, toMinor } from './money.js';

describe('money', () => {
  it('converts decimal strings to minor units without float error', () => {
    expect(toMinor('0.30', 'SGD')).toBe(30);
    expect(toMinor('0.1', 'SGD')).toBe(10);
    expect(toMinor('19.99', 'USD')).toBe(1999);
    expect(toMinor('3', 'INR')).toBe(300);
    expect(toMinor('2500', 'VND')).toBe(2500);
  });
  it('rejects more precision than the currency has, and junk', () => {
    expect(toMinor('0.301', 'SGD')).toBeNull();
    expect(toMinor('1.5', 'VND')).toBeNull();
    expect(toMinor('-1', 'SGD')).toBeNull();
    expect(toMinor('abc', 'SGD')).toBeNull();
  });
  it('formats minor units', () => {
    expect(fromMinor(30, 'SGD')).toBe('0.30');
    expect(fromMinor(5, 'SGD')).toBe('0.05');
    expect(fromMinor(1999, 'USD')).toBe('19.99');
    expect(fromMinor(2500, 'VND')).toBe('2500');
  });
});

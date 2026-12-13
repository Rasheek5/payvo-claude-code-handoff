import { z } from 'zod';

/** Settlement / pricing currencies we handle (ISO 4217) with their minor-unit exponent. */
export const CURRENCY_EXPONENT = {
  SGD: 2,
  USD: 2,
  INR: 2,
  MYR: 2,
  IDR: 2,
  THB: 2,
  PHP: 2,
  VND: 0,
} as const;
export type Currency = keyof typeof CURRENCY_EXPONENT;
export const CURRENCIES = Object.keys(CURRENCY_EXPONENT) as Currency[];
export const currencySchema = z.enum(CURRENCIES as [Currency, ...Currency[]]);

/** Decimal string ("0.30") -> integer minor units (30), without floating point. Null if not representable. */
export function toMinor(amount: string, currency: Currency): number | null {
  const exp = CURRENCY_EXPONENT[currency];
  const m = /^(\d+)(?:\.(\d+))?$/.exec(amount.trim());
  if (!m) return null;
  const frac = m[2] ?? '';
  if (frac.length > exp) return null;
  return Number(m[1]) * 10 ** exp + Number(frac.padEnd(exp, '0') || '0');
}

/** Integer minor units (30) -> decimal string ("0.30"). */
export function fromMinor(minor: number, currency: Currency): string {
  const exp = CURRENCY_EXPONENT[currency];
  if (exp === 0) return String(minor);
  const s = String(minor).padStart(exp + 1, '0');
  return `${s.slice(0, -exp)}.${s.slice(-exp)}`;
}

/** Integer minor units -> grouped display amount without the currency ("1,248.00"). */
export function formatAmount(minor: number, currency: Currency): string {
  const [int, frac] = fromMinor(minor, currency).split('.');
  const grouped = int!.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return frac === undefined ? grouped : `${grouped}.${frac}`;
}

/** "SGD 1,248.00" */
export const formatMoney = (minor: number, currency: Currency) => `${currency} ${formatAmount(minor, currency)}`;

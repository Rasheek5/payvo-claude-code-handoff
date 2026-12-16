import { fromMinor, toMinor, type Currency } from '@payvo/schemas';

const RTF = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 86400],
  ['month', 30 * 86400],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
];

/** "5 minutes ago", "in 2 days", "just now". */
export function formatRelative(iso: string, now = Date.now()): string {
  const diff = (new Date(iso).getTime() - now) / 1000;
  for (const [unit, secs] of UNITS) {
    if (Math.abs(diff) >= secs) return RTF.format(Math.round(diff / secs), unit);
  }
  return 'just now';
}

/** "13 Dec 2026". */
export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "13 Dec 2026, 14:05". */
export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** "Arjun Mehta" -> "AM", "ops@payvo.io" -> "OP". */
export function initials(nameOrEmail: string): string {
  const parts = nameOrEmail.split('@')[0]!.split(/[\s._-]+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0]![0]! + parts[1]![0]! : (parts[0] ?? '?').slice(0, 2);
  return letters.toUpperCase();
}

/** Today as YYYY-MM-DD (UTC). */
export const todayIso = () => new Date().toISOString().slice(0, 10);

/** "13 Dec 2026" in UTC: for dates that are UTC days (billing, settlements, reports). */
export const billingDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** Minor units -> input text ("399" or "12.50"); '' for none. */
export const toInput = (minor: number | undefined, currency: Currency) =>
  minor === undefined ? '' : fromMinor(minor, currency).replace(/\.0+$/, '');

/** Input text -> minor units; null when blank, NaN when not a valid amount. */
export function parseAmount(text: string, currency: Currency): number | null {
  if (!text.trim()) return null;
  return toMinor(text.replace(/,/g, ''), currency) ?? Number.NaN;
}

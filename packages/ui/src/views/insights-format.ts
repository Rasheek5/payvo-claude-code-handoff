import { fromMinor, type Currency, type PaymentMode } from '@payvo/schemas';

export type Trend = 'up' | 'dn' | 'flat';

const COMPACT = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const PLAIN = new Intl.NumberFormat('en');

/** "SGD 2.4M": dashboard figures (exact amounts live in the tables). */
export const compactMoney = (minor: number, currency: Currency) =>
  `${currency} ${COMPACT.format(Number(fromMinor(minor, currency)))}`;

/** "284K" */
export const compactCount = (n: number) => COMPACT.format(n);

/** "1,234" */
export const count = (n: number) => PLAIN.format(n);

/** "97.4%" or "—". */
export const percent = (n: number | null, digits = 1) =>
  n === null ? '—' : `${n.toFixed(digits)}%`;

/** Percent change from `previous` to `value`; null when there is nothing to compare with. */
export function pctChange(value: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((value - previous) / previous) * 100;
}

/** "↑ 12% vs last month" (or "No data for last month" when nothing to compare). */
export function changeText(pct: number | null, against: string): { text: string; trend: Trend } {
  if (pct === null) return { text: `No data for ${against}`, trend: 'flat' };
  const rounded = Math.round(pct * 10) / 10;
  if (rounded === 0) return { text: `No change vs ${against}`, trend: 'flat' };
  return {
    text: `${rounded > 0 ? '↑' : '↓'} ${Math.abs(rounded)}% vs ${against}`,
    trend: rounded > 0 ? 'up' : 'dn',
  };
}

/** "↑ 0.3 pts" for differences between two percentages. */
export function pointsText(
  value: number | null,
  previous: number | null,
): { text: string; trend: Trend } {
  if (value === null || previous === null) return { text: '—', trend: 'flat' };
  const d = Math.round((value - previous) * 10) / 10;
  if (d === 0) return { text: 'No change', trend: 'flat' };
  return { text: `${d > 0 ? '↑' : '↓'} ${Math.abs(d)} pts`, trend: d > 0 ? 'up' : 'dn' };
}

/** Insight pages default to live data; `?mode=test` shows test-mode traffic. */
export const parseMode = (raw: string | undefined): PaymentMode =>
  raw === 'test' ? 'test' : 'live';

/** Bar heights as percent of the tallest (min 2% so empty days still show). */
export function barHeights(values: number[]): number[] {
  const max = Math.max(...values, 0);
  return values.map((v) => (max === 0 ? 2 : Math.max(2, Math.round((v / max) * 100))));
}

/** Risk score colours from the prototype: ≥70 coral, ≥40 amber, else emerald. */
export const riskColour = (score: number) =>
  score >= 70 ? 'var(--coral)' : score >= 40 ? 'var(--amber)' : 'var(--emerald)';

/** API query for an insights page from its search params: mode, plus currency and month when valid. */
export function insightsQuery(params: { currency?: string; month?: string }, mode: PaymentMode): URLSearchParams {
  const q = new URLSearchParams({ mode });
  if (params.currency && /^[A-Z]{3}$/.test(params.currency)) q.set('currency', params.currency);
  if (params.month && /^\d{4}-\d{2}$/.test(params.month)) q.set('month', params.month);
  return q;
}

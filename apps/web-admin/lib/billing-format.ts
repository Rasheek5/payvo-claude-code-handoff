import {
  COUNTRY_CURRENCY,
  fromMinor,
  toMinor,
  type Currency,
  type InvoiceView,
  type SubscriptionStatus,
} from '@payvo/schemas';

/** Prototype plan pills: Starter, Growth, Business; custom plans use the Enterprise colour. */
export function planPillClass(plan: { id: string; custom: boolean }): string {
  if (plan.custom) return 'plan plan-ent';
  return `plan ${{ starter: 'plan-starter', growth: 'plan-growth', business: 'plan-biz' }[plan.id] ?? 'plan-starter'}`;
}

export const SUBSCRIPTION_BADGE: Record<SubscriptionStatus, string> = {
  active: 'b-green',
  past_due: 'b-red',
  canceled: 'b-gray',
};

export function invoiceBadge(i: Pick<InvoiceView, 'status' | 'overdue'>): { tone: string; label: string } {
  if (i.status === 'paid') return { tone: 'b-green', label: 'Paid' };
  if (i.status === 'void') return { tone: 'b-gray', label: 'Void' };
  return i.overdue ? { tone: 'b-red', label: 'Overdue' } : { tone: 'b-amber', label: 'Open' };
}

/** Local billing currencies, one per country (owner decision: plans are billed locally). */
export const BILLING_CURRENCIES = [...new Set(Object.values(COUNTRY_CURRENCY))] as Currency[];

/** Minor units -> input text ("399" or "12.50"); '' for none. */
export const toInput = (minor: number | undefined, currency: Currency) =>
  minor === undefined ? '' : fromMinor(minor, currency).replace(/\.0+$/, '');

/** Input text -> minor units; null when blank, NaN when not a valid amount. */
export function parseAmount(text: string, currency: Currency): number | null {
  if (!text.trim()) return null;
  return toMinor(text.replace(/,/g, ''), currency) ?? Number.NaN;
}

/** Today as YYYY-MM-DD (UTC: billing dates are UTC days). */
export const todayIso = () => new Date().toISOString().slice(0, 10);

/** "13 Dec 2026" in UTC (billing dates are UTC days). */
export const billingDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

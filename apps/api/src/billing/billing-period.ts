import type { BillingCycle } from '@payvo/schemas';

/**
 * Start of the period after the one starting at `from`: one month or one year later, on the
 * subscription's anchor day, clamped to the length of the month (Jan 31 -> Feb 28 -> Mar 31).
 */
export function nextPeriodStart(from: Date, cycle: BillingCycle, anchorDay: number): Date {
  const months = from.getUTCMonth() + (cycle === 'annual' ? 12 : 1);
  const year = from.getUTCFullYear() + Math.floor(months / 12);
  const month = months % 12;
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(anchorDay, daysInMonth)));
}

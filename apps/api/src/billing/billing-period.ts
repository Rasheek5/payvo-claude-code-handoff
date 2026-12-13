import type { BillingCycle } from '@payvo/schemas';

const DAY_MS = 86_400_000;

/** "2026-12-13" -> that day at 00:00 UTC. Billing dates are whole UTC days. */
export const utcDay = (isoDate: string) => new Date(`${isoDate}T00:00:00.000Z`);

/** The UTC day containing `at`, at 00:00. */
export const startOfUtcDay = (at: Date) => new Date(Math.floor(at.getTime() / DAY_MS) * DAY_MS);

export const addDays = (at: Date, days: number) => new Date(at.getTime() + days * DAY_MS);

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

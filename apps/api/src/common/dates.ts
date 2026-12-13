/** Whole-day date arithmetic in UTC. Payvo's billing dates, settlement cut-offs and reports use UTC days. */

export const DAY_MS = 86_400_000;

/** "2026-12-13" -> that day at 00:00 UTC. */
export const utcDay = (isoDate: string) => new Date(`${isoDate}T00:00:00.000Z`);

/** The UTC day containing `at`, at 00:00. */
export const startOfUtcDay = (at: Date) => new Date(Math.floor(at.getTime() / DAY_MS) * DAY_MS);

/** The first day of the UTC month containing `at` (or `months` later / earlier). */
export const startOfUtcMonth = (at: Date, months = 0) => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + months, 1));

export const addDays = (at: Date, days: number) => new Date(at.getTime() + days * DAY_MS);

/** Date -> "2026-12-13" (UTC). */
export const isoDay = (at: Date) => at.toISOString().slice(0, 10);

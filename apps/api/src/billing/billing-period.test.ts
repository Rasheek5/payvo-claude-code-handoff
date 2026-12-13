import { describe, expect, it } from 'vitest';
import { startOfUtcDay, utcDay } from '../common/dates.js';
import { nextPeriodStart } from './billing-period.js';

const iso = (d: Date) => d.toISOString().slice(0, 10);

describe('nextPeriodStart', () => {
  it('moves a month or a year on the anchor day', () => {
    expect(iso(nextPeriodStart(utcDay('2026-12-13'), 'monthly', 13))).toBe('2027-01-13');
    expect(iso(nextPeriodStart(utcDay('2026-12-13'), 'annual', 13))).toBe('2027-12-13');
  });

  it('clamps to short months and returns to the anchor day afterwards', () => {
    const feb = nextPeriodStart(utcDay('2027-01-31'), 'monthly', 31);
    expect(iso(feb)).toBe('2027-02-28');
    expect(iso(nextPeriodStart(feb, 'monthly', 31))).toBe('2027-03-31');
    expect(iso(nextPeriodStart(utcDay('2028-02-29'), 'annual', 29))).toBe('2029-02-28');
  });
});

it('startOfUtcDay drops the time of day', () => {
  expect(startOfUtcDay(new Date('2026-12-13T09:30:00Z')).toISOString()).toBe('2026-12-13T00:00:00.000Z');
});

import type { SimulateOutcome } from '@payvo/schemas';

/**
 * Payvo test processor cards. Only these numbers are accepted, so a real card number typed by
 * mistake is refused in the browser; card numbers are never sent anywhere, only the outcome.
 */
export const TEST_CARDS: Record<
  string,
  { label: string; threeDS: boolean; outcome: SimulateOutcome }
> = {
  '4242424242424242': { label: 'Succeeds', threeDS: false, outcome: { outcome: 'succeed' } },
  '4000002760003184': {
    label: 'Asks for 3-D Secure, then succeeds',
    threeDS: true,
    outcome: { outcome: 'succeed' },
  },
  '4000000000000002': {
    label: 'Declined',
    threeDS: false,
    outcome: { outcome: 'fail', failureCode: 'card_declined' },
  },
  '4000000000009995': {
    label: 'Insufficient funds',
    threeDS: false,
    outcome: { outcome: 'fail', failureCode: 'insufficient_funds' },
  },
};

/** UPI ids starting with "fail" are declined by the test processor. */
export const upiOutcome = (vpa: string): SimulateOutcome =>
  vpa.toLowerCase().startsWith('fail')
    ? { outcome: 'fail', failureCode: 'upi_declined' }
    : { outcome: 'succeed' };

/** "4242424242424242" -> "4242  4242  4242  4242" (prototype spacing). */
export const formatCardNumber = (raw: string) =>
  raw
    .replace(/\D/g, '')
    .slice(0, 16)
    .replace(/(.{4})/g, '$1  ')
    .trim();

export const formatExpiry = (raw: string) => {
  const v = raw.replace(/\D/g, '').slice(0, 4);
  return v.length >= 2 ? `${v.slice(0, 2)} / ${v.slice(2)}` : v;
};

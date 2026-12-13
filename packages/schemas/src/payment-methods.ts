import { z } from 'zod';
import type { Country } from './common.js';
import type { Currency } from './money.js';

/** Payment method codes used across the API (docs/01). 3DS is a card feature, not a method. */
export const PAYMENT_METHODS = ['cards', 'paynow', 'egiro', 'upi', 'nach', 'netbanking', 'fpx'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const paymentMethodSchema = z.enum(PAYMENT_METHODS);

export type MethodKind = 'Card' | 'Bank Transfer' | 'Recurring' | 'Online Banking';

export const PAYMENT_METHOD_INFO: Record<PaymentMethod, { label: string; kind: MethodKind; icon: string }> = {
  cards: { label: 'Cards', kind: 'Card', icon: '💳' },
  paynow: { label: 'PayNow', kind: 'Bank Transfer', icon: '🏦' },
  egiro: { label: 'eGIRO', kind: 'Recurring', icon: '🔄' },
  upi: { label: 'UPI', kind: 'Bank Transfer', icon: '📱' },
  nach: { label: 'NACH', kind: 'Recurring', icon: '🔄' },
  netbanking: { label: 'Net Banking', kind: 'Online Banking', icon: '🏛' },
  fpx: { label: 'FPX', kind: 'Online Banking', icon: '🏛' },
};

/** Which methods exist in which country. Pay Methods and routing only offer these combinations. */
export const COUNTRY_METHODS: Record<Country, readonly PaymentMethod[]> = {
  SG: ['cards', 'paynow', 'egiro'],
  IN: ['cards', 'upi', 'nach', 'netbanking'],
  MY: ['cards', 'fpx'],
  ID: ['cards'],
  TH: ['cards'],
  PH: ['cards'],
  VN: ['cards'],
};

/** Local currency per country; routing rules may also use USD. */
export const COUNTRY_CURRENCY: Record<Country, Currency> = {
  SG: 'SGD',
  IN: 'INR',
  MY: 'MYR',
  ID: 'IDR',
  TH: 'THB',
  PH: 'PHP',
  VN: 'VND',
};

export const isMethodInCountry = (country: Country, method: PaymentMethod) => COUNTRY_METHODS[country].includes(method);

import type { Currency, PaymentMode, PayoutProviderList, PayoutProviderView } from '@payvo/schemas';

/** Active providers that can pay a settlement in this mode and currency. */
export const providersFor = (list: PayoutProviderList, mode: PaymentMode, currency: Currency): PayoutProviderView[] =>
  list.data.filter((p) => p.active && p.mode === mode && p.currencies.includes(currency));

/** The provider preselected for this mode and currency, or null for a manual transfer. */
export const defaultProviderId = (list: PayoutProviderList, mode: PaymentMode, currency: Currency): string | null =>
  list.defaults.find((d) => d.mode === mode && d.currency === currency)?.provider?.id ?? null;

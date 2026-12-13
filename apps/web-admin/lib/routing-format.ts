import {
  COUNTRY_CURRENCY,
  COUNTRY_METHODS,
  type Country,
  type Currency,
  type PaymentMethod,
  type RouteSkipReason,
  type VendorSummary,
} from '@payvo/schemas';

export const SKIP_REASON: Record<RouteSkipReason, string> = {
  NO_RULE: 'No routing rule for this combination',
  RULE_DISABLED: 'The routing rule is turned off',
  METHOD_DISABLED: 'This method is switched off for the country (Pay Methods)',
  VENDOR_NOT_ACTIVE: 'Vendor is not active',
  VENDOR_NO_CREDENTIAL: 'Vendor has no active credential',
  VENDOR_NO_FEE: 'Vendor has no fee schedule for this method',
};

/** Currencies a rule may use in a country: the local one, plus USD. */
export const currenciesFor = (country: Country): Currency[] => [
  ...new Set<Currency>([COUNTRY_CURRENCY[country], 'USD']),
];

export const methodsFor = (country: Country): readonly PaymentMethod[] => COUNTRY_METHODS[country];

export const vendorsFor = (vendors: VendorSummary[], country: Country, method: PaymentMethod) =>
  vendors.filter((v) => v.countries.includes(country) && v.methods.includes(method));

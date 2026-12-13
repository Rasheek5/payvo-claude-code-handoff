import { z } from 'zod';
import { countrySchema, type Country } from './common.js';
import { currencySchema, type Currency } from './money.js';
import { isMethodInCountry, paymentMethodSchema, type PaymentMethod } from './payment-methods.js';
import { paymentModeSchema } from './payments.js';

/** Mapper = routing: (country, method, currency) -> primary vendor, optional fallback. */
export const routingRuleSchema = z
  .object({
    country: countrySchema,
    method: paymentMethodSchema,
    currency: currencySchema,
    primaryVendorId: z.string().min(1, 'Required'),
    fallbackVendorId: z.string().min(1).nullable().default(null),
    enabled: z.boolean().default(true),
  })
  .refine((r) => isMethodInCountry(r.country, r.method), { message: 'Method is not offered in this country', path: ['method'] })
  .refine((r) => r.fallbackVendorId !== r.primaryVendorId, { message: 'Fallback must differ from the primary vendor', path: ['fallbackVendorId'] });
export type RoutingRuleInput = z.input<typeof routingRuleSchema>;

export const routeQuerySchema = z.object({
  country: countrySchema,
  method: paymentMethodSchema,
  currency: currencySchema,
  /** Only count credentials usable in this mode. Omitted = any active credential. */
  mode: paymentModeSchema.optional(),
});
export type RouteQuery = z.infer<typeof routeQuerySchema>;

export interface RoutingRuleView {
  id: string;
  country: Country;
  method: PaymentMethod;
  currency: Currency;
  primary: { id: string; name: string; status: string };
  fallback: { id: string; name: string; status: string } | null;
  enabled: boolean;
  updatedAt: string;
}

export type RouteSkipReason =
  | 'NO_RULE'
  | 'RULE_DISABLED'
  | 'METHOD_DISABLED'
  | 'VENDOR_NOT_ACTIVE'
  | 'VENDOR_NO_CREDENTIAL'
  /** No fee schedule for the method: Payvo must know a vendor's cost before routing to it. */
  | 'VENDOR_NO_FEE';

/** Result of resolving a route: vendors to try, in order. Empty = cannot route. */
export interface RouteResolution {
  query: RouteQuery;
  candidates: { vendorId: string; name: string; as: 'primary' | 'fallback' }[];
  skipped: { vendorId: string | null; name: string | null; reason: RouteSkipReason }[];
}

/** Pay Methods screen: enable/disable a method in a country. */
export const methodSettingSchema = z
  .object({ country: countrySchema, method: paymentMethodSchema, enabled: z.boolean() })
  .refine((s) => isMethodInCountry(s.country, s.method), { message: 'Method is not offered in this country', path: ['method'] });

export interface MethodSettingView {
  country: Country;
  method: PaymentMethod;
  enabled: boolean;
  /** Active vendors that support this method in this country. */
  vendors: { id: string; name: string }[];
  /** Whether at least one enabled routing rule covers it. */
  routed: boolean;
}

import { z } from 'zod';

/** Launch countries (docs/01). */
export const countrySchema = z.enum(['SG', 'IN', 'MY', 'ID', 'TH', 'PH', 'VN']);
export type Country = z.infer<typeof countrySchema>;

export const COUNTRY_NAMES: Record<Country, string> = {
  SG: 'Singapore',
  IN: 'India',
  MY: 'Malaysia',
  ID: 'Indonesia',
  TH: 'Thailand',
  PH: 'Philippines',
  VN: 'Vietnam',
};

export const COUNTRY_FLAGS: Record<Country, string> = {
  SG: '🇸🇬', IN: '🇮🇳', MY: '🇲🇾', ID: '🇮🇩', TH: '🇹🇭', PH: '🇵🇭', VN: '🇻🇳',
};

/** Most metadata keys on a payment, session, refund or mandate. */
export const MAX_METADATA_KEYS = 20;

/** Merchant's own key-value pairs, returned as sent (e.g. an order id). */
export const metadataSchema = z
  .record(z.string().min(1).max(40), z.string().max(500))
  .refine((m) => Object.keys(m).length <= MAX_METADATA_KEYS, `At most ${MAX_METADATA_KEYS} keys`)
  .describe(`Your own key-value pairs (up to ${MAX_METADATA_KEYS}; keys up to 40 characters, values up to 500), returned on the object and in its webhooks.`);


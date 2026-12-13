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

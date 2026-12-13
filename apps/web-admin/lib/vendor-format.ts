import { COUNTRY_FLAGS, COUNTRY_NAMES, type Country, type VendorStatus } from '@payvo/schemas';

export const VENDOR_STATUS: Record<VendorStatus, { label: string; badge: string; dot: string }> = {
  ACTIVE: { label: 'Active', badge: 'b-green', dot: 'sdot-green' },
  PAUSED: { label: 'Paused', badge: 'b-amber', dot: 'sdot-amber' },
  DRAFT: { label: 'Draft', badge: 'b-gray', dot: 'sdot-gray' },
};

/** "Singapore · Malaysia" */
export const countriesLabel = (countries: Country[]) =>
  countries.map((c) => COUNTRY_NAMES[c]).join(' · ');

/** Flag of the vendor's first (primary) country. */
export const vendorFlag = (countries: Country[]) =>
  countries[0] ? COUNTRY_FLAGS[countries[0]] : '🌐';

export const formatUptime = (u: number | null) =>
  u === null ? '—' : `${(u * 100).toFixed(u === 1 ? 0 : 1)}%`;
export const formatLatency = (ms: number | null) => (ms === null ? '—' : `${ms}ms`);
export const formatPercent = (p: string | null) => (p === null ? '—' : `${p}%`);

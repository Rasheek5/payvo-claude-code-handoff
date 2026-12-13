/** Vendor detail tabs (docs/03). Plain module: read by the server page and the client view. */
export const VENDOR_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'credentials', label: 'Credentials' },
  { id: 'fees', label: 'Fees' },
  { id: 'coverage', label: 'Methods & Countries' },
  { id: 'health', label: 'Health & Logs' },
  { id: 'merchants', label: 'Merchants' },
] as const;
export type VendorTab = (typeof VENDOR_TABS)[number]['id'];

export const parseVendorTab = (tab: string | undefined): VendorTab =>
  VENDOR_TABS.find((t) => t.id === tab)?.id ?? 'overview';

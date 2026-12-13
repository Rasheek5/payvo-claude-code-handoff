import type { AdminModule } from '@payvo/schemas';

/**
 * Merchant detail tabs. Overview, Accounts and API Keys come from payvo-admin-v3; Payments and Webhooks are
 * added for the payments core. Directors, KYC, bank accounts and plan arrive with Phases 6–7.
 * Plain module: read by the server page and the client view.
 */
export const MERCHANT_TABS = [
  { id: 'overview', label: 'Overview', module: 'merchants' },
  { id: 'payments', label: 'Payments', module: 'merchants' },
  { id: 'accounts', label: 'Accounts', module: 'merchants' },
  { id: 'api-keys', label: 'API Keys', module: 'apiKeys' },
  { id: 'webhooks', label: 'Webhooks', module: 'webhooks' },
] as const satisfies readonly { id: string; label: string; module: AdminModule }[];
export type MerchantTab = (typeof MERCHANT_TABS)[number]['id'];

export const parseMerchantTab = (tab: string | undefined): MerchantTab =>
  MERCHANT_TABS.find((t) => t.id === tab)?.id ?? 'overview';

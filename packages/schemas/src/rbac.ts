import { z } from 'zod';

/**
 * Admin roles. Only SUPER_ADMIN and OPERATIONS appear in the prototype;
 * FINANCE, COMPLIANCE, SUPPORT are owner-approved PLACEHOLDERS (ADR-001) — revise when the
 * real role list arrives.
 */
export const adminRoleSchema = z.enum(['SUPER_ADMIN', 'OPERATIONS', 'FINANCE', 'COMPLIANCE', 'SUPPORT']);
export type AdminRole = z.infer<typeof adminRoleSchema>;

export const ADMIN_ROLE_LABELS: Record<AdminRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  OPERATIONS: 'Operations',
  FINANCE: 'Finance',
  COMPLIANCE: 'Compliance',
  SUPPORT: 'Support',
};

/** Admin panel modules, one per nav item (docs/03). */
export const ADMIN_MODULES = [
  'dashboard', 'live', 'analytics',
  'merchants', 'confirmations', 'refunds', 'settlements', 'mandates', 'webhooks', 'subscriptions',
  'vendors', 'mapper', 'methods', 'risk', 'reports', 'sandbox',
  'apiKeys', 'team', 'audit', 'settings',
] as const;
export type AdminModule = (typeof ADMIN_MODULES)[number];

export const ADMIN_MODULE_LABELS: Record<AdminModule, string> = {
  dashboard: 'Dashboard',
  live: 'Live Activity',
  analytics: 'Analytics',
  merchants: 'Merchants',
  confirmations: 'Confirmations',
  refunds: 'Refunds',
  settlements: 'Settlements',
  mandates: 'Mandates',
  webhooks: 'Webhooks',
  subscriptions: 'Subscriptions',
  vendors: 'Vendors',
  mapper: 'Mapper',
  methods: 'Pay Methods',
  risk: 'Risk Rules',
  reports: 'Reports',
  sandbox: 'Dev Sandbox',
  apiKeys: 'API Keys',
  team: 'Team & Roles',
  audit: 'Audit Log',
  settings: 'Settings',
};

export type Access = 'none' | 'view' | 'edit';

const all = (a: Access) => Object.fromEntries(ADMIN_MODULES.map((m) => [m, a])) as Record<AdminModule, Access>;

/** DRAFT permission matrix (placeholder — confirm with owner). `edit` implies `view`. */
export const ROLE_PERMISSIONS: Record<AdminRole, Record<AdminModule, Access>> = {
  SUPER_ADMIN: all('edit'),
  OPERATIONS: {
    ...all('view'),
    merchants: 'edit', confirmations: 'edit', refunds: 'edit', mandates: 'edit', webhooks: 'edit',
    vendors: 'edit', mapper: 'edit', methods: 'edit', sandbox: 'edit',
    apiKeys: 'none', team: 'none', settings: 'none',
  },
  FINANCE: {
    ...all('view'),
    refunds: 'edit', settlements: 'edit', subscriptions: 'edit', reports: 'edit',
    mapper: 'none', sandbox: 'none', apiKeys: 'none', team: 'none', settings: 'none',
  },
  COMPLIANCE: {
    ...all('view'),
    merchants: 'edit', confirmations: 'edit', risk: 'edit',
    sandbox: 'none', apiKeys: 'none', team: 'none', settings: 'none',
  },
  SUPPORT: {
    ...all('view'),
    settlements: 'none', risk: 'none', sandbox: 'none', apiKeys: 'none', team: 'none', audit: 'none', settings: 'none',
  },
};

export function can(role: AdminRole, module: AdminModule, need: Exclude<Access, 'none'>): boolean {
  const have = ROLE_PERMISSIONS[role][module];
  return need === 'view' ? have !== 'none' : have === 'edit';
}

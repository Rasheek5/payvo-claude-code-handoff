import { z } from 'zod';
import type { Access } from './rbac.js';

/**
 * Merchant app permissions (owner decisions 2026-12-16). The merchant app mirrors the admin
 * panel, scoped to one merchant. Merchants create their own roles and choose an access level
 * per module; every merchant also has one locked Owner role with full access.
 */
export const MERCHANT_MODULES = [
  'dashboard', 'live', 'analytics',
  'confirmations', 'refunds', 'settlements', 'mandates', 'webhooks', 'reports', 'sandbox',
  'apiKeys', 'team', 'audit', 'profile', 'settings',
] as const;
export type MerchantModule = (typeof MERCHANT_MODULES)[number];
export const merchantModuleSchema = z.enum(MERCHANT_MODULES);

export const MERCHANT_MODULE_LABELS: Record<MerchantModule, string> = {
  dashboard: 'Dashboard',
  live: 'Live Activity',
  analytics: 'Analytics',
  confirmations: 'Confirmations',
  refunds: 'Refunds',
  settlements: 'Settlements',
  mandates: 'Mandates',
  webhooks: 'Webhooks',
  reports: 'Reports',
  sandbox: 'Dev Sandbox',
  apiKeys: 'API Keys',
  team: 'Team & Roles',
  audit: 'Audit Log',
  profile: 'Business Profile',
  settings: 'Settings',
};

export type MerchantPermissions = Record<MerchantModule, Access>;

const accessSchema = z.enum(['none', 'view', 'edit']);
/** Every module must be present, so a role never has an undefined access level. */
export const merchantPermissionsSchema = z.object(
  Object.fromEntries(MERCHANT_MODULES.map((m) => [m, accessSchema])) as Record<MerchantModule, typeof accessSchema>,
);

const allMerchant = (a: Access) => Object.fromEntries(MERCHANT_MODULES.map((m) => [m, a])) as MerchantPermissions;

/** Full access: the locked Owner role. */
export const OWNER_PERMISSIONS: MerchantPermissions = allMerchant('edit');

export interface MerchantRoleTemplate {
  name: string;
  description: string;
  permissions: MerchantPermissions;
}

/**
 * Roles every new merchant starts with, besides Owner. Merchants can edit or delete them and
 * add their own.
 */
export const DEFAULT_MERCHANT_ROLES: readonly MerchantRoleTemplate[] = [
  {
    name: 'Admin',
    description: 'Everything except the Owner role itself.',
    permissions: allMerchant('edit'),
  },
  {
    name: 'Developer',
    description: 'API keys, webhooks and the sandbox; sees payments.',
    permissions: { ...allMerchant('view'), webhooks: 'edit', sandbox: 'edit', apiKeys: 'edit', team: 'none', profile: 'view', settings: 'none' },
  },
  {
    name: 'Finance',
    description: 'Refunds, settlements and reports.',
    permissions: { ...allMerchant('view'), refunds: 'edit', reports: 'edit', sandbox: 'none', apiKeys: 'none', team: 'none', settings: 'none' },
  },
  {
    name: 'Viewer',
    description: 'Read-only access to payments and reports.',
    permissions: { ...allMerchant('view'), sandbox: 'none', apiKeys: 'none', team: 'none', audit: 'none', settings: 'none' },
  },
];

/** Members invited before custom roles existed (2026-12-16) moved to this role. */
export const LEGACY_MEMBER_ROLE: MerchantRoleTemplate = {
  name: 'Member',
  description: 'Previous default role for invited teammates.',
  permissions: { ...allMerchant('view'), refunds: 'edit', mandates: 'edit', apiKeys: 'view', team: 'none', settings: 'none' },
};

export function canMerchant(permissions: MerchantPermissions, module: MerchantModule, need: Exclude<Access, 'none'>): boolean {
  const have = permissions[module];
  return need === 'view' ? have !== 'none' : have === 'edit';
}

export const merchantRoleInputSchema = z
  .object({
    name: z.string().trim().min(2, 'At least 2 characters').max(40),
    description: z.string().trim().max(200).optional().transform((v) => v || null),
    permissions: merchantPermissionsSchema,
  })
  .strict();
export type MerchantRoleInput = z.input<typeof merchantRoleInputSchema>;

export interface MerchantRoleView {
  id: string;
  name: string;
  description: string | null;
  /** The locked Owner role: full access, can't be edited or deleted. */
  isOwner: boolean;
  permissions: MerchantPermissions;
  memberCount: number;
}

/** The signed-in merchant user's context (part of GET /auth/merchant/me). */
export interface MerchantContext {
  id: string;
  legalName: string;
  status: string;
  /** ISO country: decides the local currency. */
  country: string;
}

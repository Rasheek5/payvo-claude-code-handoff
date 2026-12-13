import { z } from 'zod';

/** Payvo platform API keys (admin SYSTEM › API Keys). */
export const apiKeyTypeSchema = z.enum(['live', 'test', 'sandbox']);
export type ApiKeyType = z.infer<typeof apiKeyTypeSchema>;

export const API_KEY_SCOPES = [
  'payments:read',
  'payments:write',
  'refunds:write',
  'mandates:write',
  'checkout:write',
  'webhooks:read',
  'reports:read',
] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export const API_KEY_SCOPE_LABELS: Record<ApiKeyScope, string> = {
  'payments:read': 'Read payments',
  'payments:write': 'Create payments',
  'refunds:write': 'Create refunds',
  'mandates:write': 'Manage mandates',
  'checkout:write': 'Create checkout sessions',
  'webhooks:read': 'Read webhook deliveries',
  'reports:read': 'Read reports',
};

/** Expiry presets offered in the UI; `null` = never expires. */
export const API_KEY_EXPIRY_DAYS = [30, 90, 365] as const;
export const apiKeyExpirySchema = z.union([z.literal(30), z.literal(90), z.literal(365), z.null()]);

export const apiKeyCreateSchema = z.object({
  label: z.string().trim().min(1, 'Required').max(80),
  type: apiKeyTypeSchema,
  scopes: z.array(z.enum(API_KEY_SCOPES)).min(1, 'Choose at least one scope').transform((s) => [...new Set(s)]),
  expiresInDays: apiKeyExpirySchema,
});
export type ApiKeyCreate = z.input<typeof apiKeyCreateSchema>;

export const apiKeyQuerySchema = z.object({ type: apiKeyTypeSchema.optional() });

export type ApiKeyStatus = 'active' | 'expired' | 'revoked';

/** GET /admin/api-keys item. The secret is never returned after creation. */
export interface ApiKeySummary {
  id: string;
  label: string;
  type: ApiKeyType;
  /** Display form, e.g. "pvk_live_…a1B2". */
  maskedKey: string;
  scopes: ApiKeyScope[];
  status: ApiKeyStatus;
  createdAt: string;
  createdBy: string | null;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

/** POST create / rotate response: the only time the secret is shown. */
export interface ApiKeyCreated {
  key: ApiKeySummary;
  secret: string;
}

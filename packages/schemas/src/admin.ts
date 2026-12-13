import { z } from 'zod';
import { emailSchema } from './auth.js';
import { adminRoleSchema } from './rbac.js';

/** Launch countries (docs/01). */
export const countrySchema = z.enum(['SG', 'IN', 'MY', 'ID', 'TH', 'PH', 'VN']);
export type Country = z.infer<typeof countrySchema>;

export const adminInviteBodySchema = z.object({
  email: emailSchema,
  role: adminRoleSchema,
  fullName: z.string().trim().min(1).max(120).optional(),
});
export type AdminInviteBody = z.infer<typeof adminInviteBodySchema>;

export const merchantInviteBodySchema = z.object({
  email: emailSchema,
  legalName: z.string().trim().min(1).max(200),
  country: countrySchema,
});
export type MerchantInviteBody = z.infer<typeof merchantInviteBodySchema>;

export const auditLogQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  /** Return entries with id < cursor (newest first). */
  cursor: z.string().regex(/^[0-9]+$/).optional(),
  entityType: z.string().max(64).optional(),
  entityId: z.string().max(64).optional(),
  actorId: z.string().max(64).optional(),
  action: z.string().max(64).optional(),
});
export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;

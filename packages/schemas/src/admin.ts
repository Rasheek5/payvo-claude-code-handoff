import { z } from 'zod';
import { emailSchema } from './auth.js';
import { adminRoleSchema } from './rbac.js';
import { countrySchema } from './common.js';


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

export const AUDIT_PAGE_SIZE = 50;

export const auditLogQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(AUDIT_PAGE_SIZE),
  /** Return entries with id < cursor (newest first). */
  cursor: z.string().regex(/^[0-9]+$/).optional(),
  entityType: z.string().max(64).optional(),
  entityId: z.string().max(64).optional(),
  actorId: z.string().max(64).optional(),
  action: z.string().max(64).optional(),
  /** e.g. "auth." or "api_key." — matches actions starting with this. */
  actionPrefix: z.string().max(32).optional(),
});
export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;

/** GET /admin/audit-log item. */
export interface AuditEntryView {
  id: string;
  createdAt: string;
  actorType: 'ADMIN' | 'MERCHANT_USER' | 'SYSTEM';
  actorId: string | null;
  /** Email of the admin / merchant user who acted, when known. */
  actorEmail: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
}

export interface AuditPage {
  data: AuditEntryView[];
  nextCursor: string | null;
}

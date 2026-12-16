import { z } from 'zod';
import { emailSchema } from './auth.js';
import { adminRoleSchema } from './rbac.js';

export const adminStatusSchema = z.enum(['INVITED', 'ACTIVE', 'SUSPENDED']);
export type AdminStatus = z.infer<typeof adminStatusSchema>;

export const teamQuerySchema = z.object({
  role: adminRoleSchema.optional(),
  status: adminStatusSchema.optional(),
});
export type TeamQuery = z.infer<typeof teamQuerySchema>;

/** Edit modal: role and/or status. Invited users cannot change status (revoke the invite instead). */
export const teamMemberUpdateSchema = z
  .object({
    role: adminRoleSchema.optional(),
    status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  })
  .refine((b) => b.role !== undefined || b.status !== undefined, { message: 'Nothing to update' });
export type TeamMemberUpdate = z.infer<typeof teamMemberUpdateSchema>;

/** A team member in either panel; `role` is an admin role or a merchant role id. */
export interface PanelMember<Role extends string = string> {
  id: string;
  email: string;
  fullName: string | null;
  role: Role;
  status: AdminStatus;
  lastLoginAt: string | null;
  createdAt: string;
  /** Pending invites only. */
  inviteExpiresAt: string | null;
}

/** GET /admin/team item. */
export type TeamMember = PanelMember<z.infer<typeof adminRoleSchema>>;

// ---- Merchant panel → Team & Roles ----
const merchantRoleIdSchema = z.string().regex(/^mrl_[A-Za-z0-9_-]{1,80}$/, 'Choose a role');

/** GET /merchant/team item: `role` is the MerchantRole id. */
export type MerchantTeamMember = PanelMember;

export const merchantMemberInviteSchema = z.object({
  email: emailSchema,
  fullName: z.string().trim().min(1).max(120).optional(),
  role: merchantRoleIdSchema,
});
export type MerchantMemberInvite = z.infer<typeof merchantMemberInviteSchema>;

export const merchantMemberUpdateSchema = z
  .object({
    role: merchantRoleIdSchema.optional(),
    status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  })
  .refine((b) => b.role !== undefined || b.status !== undefined, { message: 'Nothing to update' });
export type MerchantMemberUpdate = z.infer<typeof merchantMemberUpdateSchema>;

import { z } from 'zod';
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

/** GET /admin/team item. */
export interface TeamMember {
  id: string;
  email: string;
  fullName: string | null;
  role: z.infer<typeof adminRoleSchema>;
  status: AdminStatus;
  lastLoginAt: string | null;
  createdAt: string;
  /** Pending invites only. */
  inviteExpiresAt: string | null;
}

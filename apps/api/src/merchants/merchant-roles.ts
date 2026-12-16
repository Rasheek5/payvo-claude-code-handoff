import type { Prisma } from '@payvo/db';
import { DEFAULT_MERCHANT_ROLES, OWNER_PERMISSIONS } from '@payvo/schemas';
import { publicId } from '../common/ids.js';

export const OWNER_ROLE_NAME = 'Owner';

/** Prisma filter for a merchant's owners (users holding the locked Owner role). */
export const OWNERS = { role: { isOwner: true } } satisfies Prisma.MerchantUserWhereInput;

/**
 * The roles a new merchant starts with: the locked Owner role plus the editable defaults
 * (merchant-rbac.ts). Returns the nested create and the Owner role's id for the first user.
 */
export function defaultRolesData(): { ownerRoleId: string; roles: Prisma.MerchantRoleCreateNestedManyWithoutMerchantInput } {
  const ownerRoleId = publicId('mrl');
  return {
    ownerRoleId,
    roles: {
      create: [
        { id: ownerRoleId, name: OWNER_ROLE_NAME, description: 'Full access. Can’t be changed or deleted.', isOwner: true, permissions: OWNER_PERMISSIONS },
        ...DEFAULT_MERCHANT_ROLES.map((r) => ({ id: publicId('mrl'), name: r.name, description: r.description, permissions: r.permissions })),
      ],
    },
  };
}

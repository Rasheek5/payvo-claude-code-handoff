import { Injectable } from '@nestjs/common';
import { MERCHANT_MODULES, merchantPermissionsSchema, type AdminRole, type MerchantContext, type MerchantPermissions, type Realm } from '@payvo/schemas';
import type { UserStatus } from '@payvo/db';
import { PrismaService, type Db } from '../prisma/prisma.service.js';

/** The fields auth needs, common to AdminUser and MerchantUser. */
export interface AuthUser {
  id: string;
  realm: Realm;
  email: string;
  fullName: string | null;
  status: UserStatus;
  passwordHash: string | null;
  emailVerifiedAt: Date | null;
  /** Admin only. */
  role?: AdminRole;
  /** Merchant only. */
  merchantId?: string;
  /** Merchant only: the user's role and what it grants. */
  merchantRole?: { id: string; name: string; isOwner: boolean; permissions: MerchantPermissions };
  /** Merchant only. */
  merchant?: MerchantContext;
}

const NO_ACCESS = Object.fromEntries(MERCHANT_MODULES.map((m) => [m, 'none'])) as MerchantPermissions;

/** Stored role permissions, read defensively: a malformed row grants nothing. */
export const parsePermissions = (json: unknown): MerchantPermissions => merchantPermissionsSchema.safeParse(json).data ?? NO_ACCESS;

export interface UserUpdate {
  passwordHash?: string;
  status?: UserStatus;
  emailVerifiedAt?: Date;
  lastLoginAt?: Date;
  fullName?: string;
  /** Merchant only. */
  jobTitle?: string | null;
  phone?: string | null;
}

type Row = Pick<AuthUser, 'id' | 'email' | 'fullName' | 'status' | 'passwordHash' | 'emailVerifiedAt'>;
const pick = (u: Row): Row => ({
  id: u.id,
  email: u.email,
  fullName: u.fullName,
  status: u.status,
  passwordHash: u.passwordHash,
  emailVerifiedAt: u.emailVerifiedAt,
});

/** Realm-aware access to the two user tables (admin staff vs merchant users). */
@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async find(realm: Realm, where: { id: string } | { email: string }, db: Db = this.prisma): Promise<AuthUser | null> {
    if (realm === 'admin') {
      const u = await db.adminUser.findUnique({ where });
      return u && { ...pick(u), realm, role: u.role };
    }
    const u = await db.merchantUser.findUnique({ where, include: { role: true, merchant: { select: { id: true, legalName: true, status: true, country: true } } } });
    return (
      u && {
        ...pick(u),
        realm,
        merchantId: u.merchantId,
        merchantRole: { id: u.role.id, name: u.role.name, isOwner: u.role.isOwner, permissions: parsePermissions(u.role.permissions) },
        merchant: u.merchant,
      }
    );
  }

  async update(realm: Realm, id: string, data: UserUpdate, db: Db = this.prisma): Promise<void> {
    if (realm === 'admin') {
      const { jobTitle: _j, phone: _p, ...adminData } = data;
      await db.adminUser.update({ where: { id }, data: adminData });
    } else {
      await db.merchantUser.update({ where: { id }, data });
    }
  }
}

/** What the API returns about the signed-in user (never the password hash). */
export function publicUser(u: AuthUser) {
  return {
    id: u.id,
    realm: u.realm,
    email: u.email,
    fullName: u.fullName,
    status: u.status,
    ...(u.role ? { role: u.role } : {}),
    ...(u.merchantId ? { merchantId: u.merchantId } : {}),
  };
}

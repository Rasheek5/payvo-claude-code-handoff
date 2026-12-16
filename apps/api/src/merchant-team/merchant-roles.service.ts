import { Injectable } from '@nestjs/common';
import { Prisma, type MerchantRole } from '@payvo/db';
import type { MerchantRoleView, merchantRoleInputSchema } from '@payvo/schemas';
import type { z } from 'zod';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { apiError, notFound } from '../common/errors.js';
import { publicId } from '../common/ids.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService, type Db } from '../prisma/prisma.service.js';
import { parsePermissions } from '../users/users.service.js';

type Input = z.output<typeof merchantRoleInputSchema>;
const ENTITY = 'MerchantRole';
const MAX_ROLES = 30;

/**
 * A merchant's own roles (Team & Roles). The locked Owner role can't be edited or deleted; a role
 * still held by someone can't be deleted. Permission changes apply on the holders' next request.
 */
@Injectable()
export class MerchantRolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  async list(merchantId: string): Promise<MerchantRoleView[]> {
    const roles = await this.prisma.merchantRole.findMany({
      where: { merchantId },
      include: { _count: { select: { users: true } } },
      orderBy: [{ isOwner: 'desc' }, { createdAt: 'asc' }, { name: 'asc' }],
    });
    return roles.map((r) => toView(r, r._count.users));
  }

  /** The role, if it is this merchant's. */
  async find(db: Db, merchantId: string, id: string): Promise<MerchantRole> {
    const role = await db.merchantRole.findFirst({ where: { id, merchantId } });
    if (!role) throw apiError(400, 'VALIDATION_FAILED', 'Unknown role', { issues: [{ path: 'role', message: 'Choose one of your roles' }] });
    return role;
  }

  async create(actor: Actor, merchantId: string, input: Input, meta: RequestMeta): Promise<MerchantRoleView> {
    const role = await uniqueName(() =>
      this.prisma.$transaction(async (tx) => {
        if ((await tx.merchantRole.count({ where: { merchantId } })) >= MAX_ROLES) {
          throw apiError(409, 'LIMIT_REACHED', `A merchant can have up to ${MAX_ROLES} roles`);
        }
        const created = await tx.merchantRole.create({
          data: { id: publicId('mrl'), merchantId, name: input.name, description: input.description, permissions: input.permissions, createdAt: this.clock.now() },
        });
        await this.audit.record({ actor, action: 'merchant_role.created', entityType: ENTITY, entityId: created.id, after: snapshot(created), meta }, tx);
        return created;
      }),
    );
    return toView(role, 0);
  }

  async update(actor: Actor, merchantId: string, id: string, input: Input, meta: RequestMeta): Promise<MerchantRoleView> {
    const role = await uniqueName(() =>
      this.prisma.$transaction(async (tx) => {
        const before = await this.editableOrThrow(tx, merchantId, id);
        const after = await tx.merchantRole.update({ where: { id }, data: { name: input.name, description: input.description, permissions: input.permissions } });
        await this.audit.record({ actor, action: 'merchant_role.updated', entityType: ENTITY, entityId: id, before: snapshot(before), after: snapshot(after), meta }, tx);
        return after;
      }),
    );
    return toView(role, await this.prisma.merchantUser.count({ where: { roleId: id } }));
  }

  async remove(actor: Actor, merchantId: string, id: string, meta: RequestMeta): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const role = await this.editableOrThrow(tx, merchantId, id);
      const holders = await tx.merchantUser.count({ where: { roleId: id } });
      if (holders) throw apiError(409, 'ROLE_IN_USE', `${holders} ${holders === 1 ? 'person has' : 'people have'} this role. Move them to another role first.`);
      await tx.merchantRole.delete({ where: { id } });
      await this.audit.record({ actor, action: 'merchant_role.deleted', entityType: ENTITY, entityId: id, before: snapshot(role), meta }, tx);
    });
  }

  private async editableOrThrow(db: Db, merchantId: string, id: string): Promise<MerchantRole> {
    const role = await db.merchantRole.findFirst({ where: { id, merchantId } });
    if (!role) throw notFound('Role');
    if (role.isOwner) throw apiError(409, 'INVALID_STATE', 'The Owner role can’t be changed');
    return role;
  }
}

async function uniqueName<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      throw apiError(409, 'NAME_TAKEN', 'A role with this name already exists', { issues: [{ path: 'name', message: 'Already in use' }] });
    }
    throw e;
  }
}

const snapshot = (r: MerchantRole) => ({ name: r.name, description: r.description, permissions: r.permissions as Prisma.InputJsonValue });

function toView(r: MerchantRole, memberCount: number): MerchantRoleView {
  return { id: r.id, name: r.name, description: r.description, isOwner: r.isOwner, permissions: parsePermissions(r.permissions), memberCount };
}

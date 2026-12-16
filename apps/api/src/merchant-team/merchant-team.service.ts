import { Injectable } from '@nestjs/common';
import type { MerchantUser } from '@payvo/db';
import type { MerchantMemberInvite, MerchantMemberUpdate, MerchantTeamMember } from '@payvo/schemas';
import type { Actor } from '../audit/audit.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SetupTokenService } from '../auth/setup-token.service.js';
import { apiError, notFound } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { EmailService } from '../email/email.service.js';
import { OWNERS } from '../merchants/merchant-roles.js';
import { PrismaService, type Db } from '../prisma/prisma.service.js';
import { SessionService } from '../session/session.service.js';
import { MerchantRolesService } from './merchant-roles.service.js';

const ENTITY = 'MerchantUser';

/** Who is managing the team: their audit actor, whether they are an Owner, and a name for emails. */
export interface TeamManager {
  actor: Actor;
  merchantId: string;
  isOwner: boolean;
  name: string;
}

type Member = MerchantUser & { role: { isOwner: boolean } };

/**
 * Merchant panel → Team & Roles: invite teammates, change their role, suspend them. Mirrors the
 * staff Team screen. Guardrails: nobody changes themselves, only Owners grant, change or revoke
 * the Owner role, and the last active Owner can't be demoted or suspended.
 */
@Injectable()
export class MerchantTeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly roles: MerchantRolesService,
    private readonly setupTokens: SetupTokenService,
    private readonly email: EmailService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  async list(merchantId: string): Promise<MerchantTeamMember[]> {
    const users = await this.prisma.merchantUser.findMany({ where: { merchantId }, orderBy: { createdAt: 'asc' } });
    const expiries = await this.openInviteExpiries(users.filter((u) => u.status === 'INVITED').map((u) => u.id));
    return users.map((u) => toMember(u, expiries.get(u.id) ?? null));
  }

  async invite(by: TeamManager, body: MerchantMemberInvite, meta: RequestMeta): Promise<MerchantTeamMember> {
    if (await this.prisma.merchantUser.findUnique({ where: { email: body.email } })) {
      throw apiError(409, 'EMAIL_TAKEN', 'This email already has a Payvo merchant account');
    }
    const { user, token, expiresAt, legalName } = await this.prisma.$transaction(async (tx) => {
      const role = await this.roles.find(tx, by.merchantId, body.role);
      if (role.isOwner) ownersOnly(by);
      const user = await tx.merchantUser.create({ data: { merchantId: by.merchantId, email: body.email, fullName: body.fullName, roleId: role.id } });
      const { token, expiresAt } = await this.setupTokens.issue(tx, { type: 'member', realm: 'merchant', subjectId: user.id, createdById: by.actor.id });
      await this.audit.record({ actor: by.actor, action: 'merchant_user.invited', entityType: ENTITY, entityId: user.id, after: { email: user.email, role: role.name }, meta }, tx);
      const { legalName } = await tx.merchant.findUniqueOrThrow({ where: { id: by.merchantId }, select: { legalName: true } });
      return { user, token, expiresAt, legalName };
    });
    await this.email.sendMemberInvite(user.email, token, legalName, by.name);
    return toMember(user, expiresAt);
  }

  async update(by: TeamManager, id: string, body: MerchantMemberUpdate, meta: RequestMeta): Promise<MerchantTeamMember> {
    if (by.actor.id === id) throw apiError(409, 'SELF_CHANGE_FORBIDDEN', 'You cannot change your own role or status');

    const { before, after } = await this.prisma.$transaction(
      async (tx) => {
        const before = await this.findOrThrow(tx, by, id);
        if (body.status && before.status === 'INVITED') {
          throw apiError(409, 'INVALID_STATE', 'This person has not accepted their invite yet. Revoke the invite instead.');
        }
        const role = body.role ? await this.roles.find(tx, by.merchantId, body.role) : null;
        if (role?.isOwner) ownersOnly(by);
        const losesOwner = before.role.isOwner && before.status === 'ACTIVE' && ((role && !role.isOwner) || body.status === 'SUSPENDED');
        if (losesOwner && (await tx.merchantUser.count({ where: { merchantId: by.merchantId, status: 'ACTIVE', id: { not: id }, ...OWNERS } })) === 0) {
          throw apiError(409, 'LAST_OWNER', 'There must always be at least one active Owner');
        }
        const after = await tx.merchantUser.update({ where: { id }, data: { roleId: role?.id, status: body.status } });
        await this.audit.record(
          { actor: by.actor, action: 'merchant_user.updated', entityType: ENTITY, entityId: id, before: { roleId: before.roleId, status: before.status }, after: { roleId: after.roleId, status: after.status }, meta },
          tx,
        );
        return { before, after };
      },
      // Serializable: two Owners demoting each other concurrently can't both pass the guard.
      { isolationLevel: 'Serializable' },
    );

    if (after.status === 'SUSPENDED' && before.status !== 'SUSPENDED') await this.sessions.revokeAll('merchant', id);
    return toMember(after, null);
  }

  async resendInvite(by: TeamManager, id: string, meta: RequestMeta): Promise<MerchantTeamMember> {
    const { user, token, expiresAt, legalName } = await this.prisma.$transaction(async (tx) => {
      const user = await this.findInvitedOrThrow(tx, by, id);
      const { token, expiresAt } = await this.setupTokens.issue(tx, { type: 'member', realm: 'merchant', subjectId: id, createdById: by.actor.id });
      await this.audit.record({ actor: by.actor, action: 'merchant_user.invite_resent', entityType: ENTITY, entityId: id, meta }, tx);
      const { legalName } = await tx.merchant.findUniqueOrThrow({ where: { id: by.merchantId }, select: { legalName: true } });
      return { user, token, expiresAt, legalName };
    });
    await this.email.sendMemberInvite(user.email, token, legalName, by.name);
    return toMember(user, expiresAt);
  }

  /** Cancels a pending invite: the never-activated user is removed so the email can be invited again. */
  async revokeInvite(by: TeamManager, id: string, meta: RequestMeta): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const user = await this.findInvitedOrThrow(tx, by, id);
      await this.setupTokens.revokeOpen(tx, 'merchant', id);
      await tx.merchantUser.delete({ where: { id } });
      await this.audit.record({ actor: by.actor, action: 'merchant_user.invite_revoked', entityType: ENTITY, entityId: id, before: { email: user.email }, meta }, tx);
    });
  }

  /** A member of the manager's merchant. Owners can only be managed by Owners. */
  private async findOrThrow(db: Db, by: TeamManager, id: string): Promise<Member> {
    const user = await db.merchantUser.findFirst({ where: { id, merchantId: by.merchantId }, include: { role: { select: { isOwner: true } } } });
    if (!user) throw notFound('Team member');
    if (user.role.isOwner) ownersOnly(by);
    return user;
  }

  private async findInvitedOrThrow(db: Db, by: TeamManager, id: string): Promise<Member> {
    const user = await this.findOrThrow(db, by, id);
    if (user.status !== 'INVITED') throw apiError(409, 'INVALID_STATE', 'This person has already accepted their invite');
    return user;
  }

  private async openInviteExpiries(ids: string[]): Promise<Map<string, Date>> {
    if (!ids.length) return new Map();
    const tokens = await this.prisma.setupToken.findMany({
      where: { realm: 'merchant', type: 'member', subjectId: { in: ids }, usedAt: null, revokedAt: null },
      select: { subjectId: true, expiresAt: true },
    });
    return new Map(tokens.map((t) => [t.subjectId, t.expiresAt]));
  }
}

function ownersOnly(by: TeamManager): void {
  if (!by.isOwner) throw apiError(403, 'FORBIDDEN', 'Only an Owner can grant or change the Owner role');
}

function toMember(u: MerchantUser, inviteExpiresAt: Date | null): MerchantTeamMember {
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    role: u.roleId,
    status: u.status,
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    createdAt: u.createdAt.toISOString(),
    inviteExpiresAt: inviteExpiresAt?.toISOString() ?? null,
  };
}

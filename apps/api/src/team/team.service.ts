import { Injectable } from '@nestjs/common';
import type { AdminUser } from '@payvo/db';
import type { AdminInviteBody, TeamMember, TeamMemberUpdate, TeamQuery } from '@payvo/schemas';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { apiError, notFound } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { EmailService } from '../email/email.service.js';
import { PrismaService, type Db } from '../prisma/prisma.service.js';
import { SessionService } from '../session/session.service.js';
import { SetupTokenService } from '../auth/setup-token.service.js';
import { SecurityAlerts } from '../security/security-alerts.service.js';

const ENTITY = 'AdminUser';

/** Admin staff management (SYSTEM › Team & Roles). */
@Injectable()
export class TeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly setupTokens: SetupTokenService,
    private readonly email: EmailService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly alerts: SecurityAlerts,
  ) {}

  async list(q: TeamQuery): Promise<TeamMember[]> {
    const users = await this.prisma.adminUser.findMany({
      where: { ...(q.role ? { role: q.role } : {}), ...(q.status ? { status: q.status } : {}) },
      orderBy: { createdAt: 'asc' },
    });
    const expiries = await this.openInviteExpiries(users.filter((u) => u.status === 'INVITED').map((u) => u.id));
    return users.map((u) => toMember(u, expiries.get(u.id) ?? null));
  }

  async invite(actor: Actor, body: AdminInviteBody, meta: RequestMeta): Promise<TeamMember> {
    if (await this.prisma.adminUser.findUnique({ where: { email: body.email } })) {
      throw apiError(409, 'EMAIL_TAKEN', 'An admin with this email already exists');
    }
    const { user, token, expiresAt } = await this.prisma.$transaction(async (tx) => {
      const user = await tx.adminUser.create({
        data: { email: body.email, role: body.role, fullName: body.fullName, invitedById: actor.id ?? null },
      });
      const { token, expiresAt } = await this.setupTokens.issue(tx, { type: 'admin', realm: 'admin', subjectId: user.id, createdById: actor.id });
      await this.audit.record(
        { actor, action: 'admin.invite', entityType: ENTITY, entityId: user.id, after: { email: user.email, role: user.role }, meta },
        tx,
      );
      return { user, token, expiresAt };
    });
    if (body.role === 'SUPER_ADMIN') {
      await this.alerts.raise('super_admin_granted', { subject: user.id, entityType: ENTITY, entityId: user.id, facts: { how: 'Invited as Super Admin', by: actor.id ?? null } });
    }
    await this.email.sendAdminInvite(user.email, token);
    return toMember(user, expiresAt);
  }

  /**
   * Change role and/or status. Guardrails: no self-changes (avoids self-lockout), invited users
   * have no status to change, and the last active Super Admin can't be demoted or suspended.
   */
  async update(actor: Actor, id: string, body: TeamMemberUpdate, meta: RequestMeta): Promise<TeamMember> {
    if (actor.id === id) throw apiError(409, 'SELF_CHANGE_FORBIDDEN', 'You cannot change your own role or status');

    const { before, after } = await this.prisma.$transaction(
      async (tx) => {
        const before = await this.findOrThrow(tx, id);
        if (body.status && before.status === 'INVITED') {
          throw apiError(409, 'INVALID_STATE', 'This user has not accepted their invite yet. Revoke the invite instead.');
        }
        if (removesSuperAdmin(before, body) && (await countOtherActiveSuperAdmins(tx, id)) === 0) {
          throw apiError(409, 'LAST_SUPER_ADMIN', 'There must always be at least one active Super Admin');
        }
        const after = await tx.adminUser.update({ where: { id }, data: { role: body.role, status: body.status } });
        await this.audit.record(
          {
            actor,
            action: 'admin.update',
            entityType: ENTITY,
            entityId: id,
            before: { role: before.role, status: before.status },
            after: { role: after.role, status: after.status },
            meta,
          },
          tx,
        );
        return { before, after };
      },
      // Serializable: two admins demoting each other concurrently can't both pass the guard.
      { isolationLevel: 'Serializable' },
    );

    if (after.status === 'SUSPENDED' && before.status !== 'SUSPENDED') {
      await this.sessions.revokeAll('admin', id);
    }
    if (after.role === 'SUPER_ADMIN' && before.role !== 'SUPER_ADMIN') {
      await this.alerts.raise('super_admin_granted', { subject: id, entityType: ENTITY, entityId: id, facts: { how: `Role changed from ${before.role}`, by: actor.id ?? null } });
    }
    return toMember(after, null);
  }

  async resendInvite(actor: Actor, id: string, meta: RequestMeta): Promise<TeamMember> {
    const { user, token, expiresAt } = await this.prisma.$transaction(async (tx) => {
      const user = await this.findInvitedOrThrow(tx, id);
      const { token, expiresAt } = await this.setupTokens.issue(tx, { type: 'admin', realm: 'admin', subjectId: id, createdById: actor.id });
      await this.audit.record({ actor, action: 'admin.invite_resent', entityType: ENTITY, entityId: id, meta }, tx);
      return { user, token, expiresAt };
    });
    await this.email.sendAdminInvite(user.email, token);
    return toMember(user, expiresAt);
  }

  /** Cancels a pending invite: the never-activated user record is removed so the email can be re-invited. */
  async revokeInvite(actor: Actor, id: string, meta: RequestMeta): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const user = await this.findInvitedOrThrow(tx, id);
      await this.setupTokens.revokeOpen(tx, 'admin', id);
      await tx.adminUser.delete({ where: { id } });
      await this.audit.record(
        { actor, action: 'admin.invite_revoked', entityType: ENTITY, entityId: id, before: { email: user.email, role: user.role }, meta },
        tx,
      );
    });
  }

  private async findOrThrow(db: Db, id: string): Promise<AdminUser> {
    const user = await db.adminUser.findUnique({ where: { id } });
    if (!user) throw notFound('Team member');
    return user;
  }

  private async findInvitedOrThrow(db: Db, id: string): Promise<AdminUser> {
    const user = await this.findOrThrow(db, id);
    if (user.status !== 'INVITED') throw apiError(409, 'INVALID_STATE', 'This user has already accepted their invite');
    return user;
  }

  private async openInviteExpiries(ids: string[]): Promise<Map<string, Date>> {
    if (!ids.length) return new Map();
    const tokens = await this.prisma.setupToken.findMany({
      where: { realm: 'admin', type: 'admin', subjectId: { in: ids }, usedAt: null, revokedAt: null },
      select: { subjectId: true, expiresAt: true },
    });
    return new Map(tokens.map((t) => [t.subjectId, t.expiresAt]));
  }
}

function removesSuperAdmin(user: AdminUser, change: TeamMemberUpdate): boolean {
  if (user.role !== 'SUPER_ADMIN' || user.status !== 'ACTIVE') return false;
  return (change.role !== undefined && change.role !== 'SUPER_ADMIN') || change.status === 'SUSPENDED';
}

function countOtherActiveSuperAdmins(db: Db, excludeId: string): Promise<number> {
  return db.adminUser.count({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE', id: { not: excludeId } } });
}

function toMember(u: AdminUser, inviteExpiresAt: Date | null): TeamMember {
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    role: u.role,
    status: u.status,
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    createdAt: u.createdAt.toISOString(),
    inviteExpiresAt: inviteExpiresAt?.toISOString() ?? null,
  };
}

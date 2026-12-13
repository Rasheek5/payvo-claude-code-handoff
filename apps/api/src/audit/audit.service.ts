import { Injectable } from '@nestjs/common';
import type { ActorType, Prisma } from '@payvo/db';
import type { AuditEntryView, AuditLogQuery, AuditPage } from '@payvo/schemas';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService, type Db } from '../prisma/prisma.service.js';

export interface Actor {
  type: ActorType;
  id?: string | null;
}

export const SYSTEM: Actor = { type: 'SYSTEM' };

export interface AuditEntry {
  actor: Actor | null;
  action: string;
  entityType?: string;
  entityId?: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  meta?: RequestMeta;
}

/**
 * Append-only audit trail. The DB trigger rejects UPDATE/DELETE on AuditLog.
 * Pass a transaction client so the entry commits/rolls back with the change it describes.
 * NEVER put secrets, password hashes, OTP codes or tokens in before/after.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(e: AuditEntry, db: Db = this.prisma): Promise<void> {
    await db.auditLog.create({
      data: {
        actorType: e.actor?.type ?? 'SYSTEM',
        actorId: e.actor?.id ?? null,
        action: e.action,
        entityType: e.entityType,
        entityId: e.entityId,
        before: e.before,
        after: e.after,
        ip: e.meta?.ip,
        userAgent: e.meta?.userAgent,
      },
    });
  }

  async list(q: AuditLogQuery): Promise<AuditPage> {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        ...(q.cursor ? { id: { lt: BigInt(q.cursor) } } : {}),
        ...(q.entityType ? { entityType: q.entityType } : {}),
        ...(q.entityId ? { entityId: q.entityId } : {}),
        ...(q.actorId ? { actorId: q.actorId } : {}),
        ...(q.action ? { action: q.action } : q.actionPrefix ? { action: { startsWith: q.actionPrefix } } : {}),
      },
      orderBy: { id: 'desc' },
      take: q.limit + 1,
    });
    const page = rows.slice(0, q.limit);
    const emails = await this.actorEmails(page);
    const data: AuditEntryView[] = page.map((r) => ({
      id: r.id.toString(),
      createdAt: r.createdAt.toISOString(),
      actorType: r.actorType,
      actorId: r.actorId,
      actorEmail: (r.actorId && emails.get(`${r.actorType}:${r.actorId}`)) ?? null,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      before: r.before,
      after: r.after,
      ip: r.ip,
    }));
    return { data, nextCursor: rows.length > q.limit ? data.at(-1)!.id : null };
  }

  /** One query per actor table, keyed "ADMIN:<id>" / "MERCHANT_USER:<id>". */
  private async actorEmails(rows: { actorType: ActorType; actorId: string | null }[]): Promise<Map<string, string>> {
    const idsOf = (type: ActorType) => [...new Set(rows.filter((r) => r.actorType === type && r.actorId).map((r) => r.actorId!))];
    const [admins, merchants] = await Promise.all([
      this.prisma.adminUser.findMany({ where: { id: { in: idsOf('ADMIN') } }, select: { id: true, email: true } }),
      this.prisma.merchantUser.findMany({ where: { id: { in: idsOf('MERCHANT_USER') } }, select: { id: true, email: true } }),
    ]);
    return new Map([...admins.map((a) => [`ADMIN:${a.id}`, a.email] as const), ...merchants.map((m) => [`MERCHANT_USER:${m.id}`, m.email] as const)]);
  }
}

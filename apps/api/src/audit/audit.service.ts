import { Injectable } from '@nestjs/common';
import type { ActorType, Prisma } from '@payvo/db';
import type { AuditLogQuery } from '@payvo/schemas';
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

  async list(q: AuditLogQuery) {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        ...(q.cursor ? { id: { lt: BigInt(q.cursor) } } : {}),
        ...(q.entityType ? { entityType: q.entityType } : {}),
        ...(q.entityId ? { entityId: q.entityId } : {}),
        ...(q.actorId ? { actorId: q.actorId } : {}),
        ...(q.action ? { action: q.action } : {}),
      },
      orderBy: { id: 'desc' },
      take: q.limit + 1,
    });
    const page = rows.slice(0, q.limit).map((r) => ({ ...r, id: r.id.toString() }));
    return { data: page, nextCursor: rows.length > q.limit ? page.at(-1)!.id : null };
  }
}

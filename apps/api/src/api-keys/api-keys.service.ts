import { Injectable } from '@nestjs/common';
import type { ApiKey } from '@payvo/db';
import type { ApiKeyCreated, ApiKeyScope, ApiKeyStatus, ApiKeySummary, ApiKeyType } from '@payvo/schemas';
import { apiKeyCreateSchema } from '@payvo/schemas';
import type { z } from 'zod';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { apiError, notFound } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { PrismaService, type Db } from '../prisma/prisma.service.js';
import { SecurityAlerts } from '../security/security-alerts.service.js';

type CreateInput = z.output<typeof apiKeyCreateSchema>;
const ENTITY = 'ApiKey';
const DAY_MS = 24 * 3600 * 1000;

/** `pvk_live_…` etc. The type prefix makes leaked keys easy to recognise and route in secret scanners. */
const prefixOf = (type: ApiKeyType) => `pvk_${type}_`;

/**
 * Payvo platform API keys. Secrets are 256-bit random values; only their SHA-256 is stored
 * (a fast hash is appropriate for high-entropy secrets), and the plaintext is returned exactly once.
 */
@Injectable()
export class ApiKeysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly alerts: SecurityAlerts,
  ) {}

  async list(type?: ApiKeyType): Promise<ApiKeySummary[]> {
    const keys = await this.prisma.apiKey.findMany({ where: type ? { type } : {}, orderBy: { createdAt: 'desc' } });
    const creators = await this.creatorEmails(keys.map((k) => k.createdById));
    return keys.map((k) => this.toSummary(k, creators.get(k.createdById) ?? null));
  }

  async create(actor: Actor, input: CreateInput, meta: RequestMeta): Promise<ApiKeyCreated> {
    const expiresAt = input.expiresInDays ? new Date(this.clock.now().getTime() + input.expiresInDays * DAY_MS) : null;
    const created = await this.prisma.$transaction(async (tx) => {
      const created = await this.insert(tx, actor, { label: input.label, type: input.type, scopes: input.scopes, expiresAt });
      await this.audit.record(
        {
          actor,
          action: 'api_key.created',
          entityType: ENTITY,
          entityId: created.key.id,
          after: { label: input.label, type: input.type, scopes: input.scopes, expiresAt: expiresAt?.toISOString() ?? null },
          meta,
        },
        tx,
      );
      return created;
    });
    if (input.type === 'live') {
      await this.alerts.raise('live_key_issued', { subject: created.key.id, entityType: ENTITY, entityId: created.key.id, facts: { key: 'Platform API key', label: input.label, issuedBy: actor.id ?? null } });
    }
    return created;
  }

  async revoke(actor: Actor, id: string, meta: RequestMeta): Promise<ApiKeySummary> {
    return this.prisma.$transaction(async (tx) => {
      const key = await this.findActiveOrThrow(tx, id);
      const revoked = await tx.apiKey.update({ where: { id: key.id }, data: { revokedAt: this.clock.now(), revokedById: actor.id } });
      await this.audit.record({ actor, action: 'api_key.revoked', entityType: ENTITY, entityId: id, after: { label: key.label }, meta }, tx);
      return this.toSummary(revoked, null);
    });
  }

  /** Issues a replacement with the same label, type, scopes and lifetime, and revokes the old key at once. */
  async rotate(actor: Actor, id: string, meta: RequestMeta): Promise<ApiKeyCreated> {
    return this.prisma.$transaction(async (tx) => {
      const old = await this.findActiveOrThrow(tx, id, { allowExpired: true });
      const now = this.clock.now();
      const lifetime = old.expiresAt ? old.expiresAt.getTime() - old.createdAt.getTime() : null;
      await tx.apiKey.update({ where: { id: old.id }, data: { revokedAt: now, revokedById: actor.id } });
      const created = await this.insert(tx, actor, {
        label: old.label,
        type: old.type,
        scopes: old.scopes as ApiKeyScope[],
        expiresAt: lifetime ? new Date(now.getTime() + lifetime) : null,
        rotatedFromId: old.id,
      });
      await this.audit.record(
        { actor, action: 'api_key.rotated', entityType: ENTITY, entityId: created.key.id, after: { rotatedFromId: old.id, label: old.label }, meta },
        tx,
      );
      return created;
    });
  }

  private async insert(
    db: Db,
    actor: Actor,
    k: { label: string; type: ApiKeyType; scopes: ApiKeyScope[]; expiresAt: Date | null; rotatedFromId?: string },
  ): Promise<ApiKeyCreated> {
    const secret = prefixOf(k.type) + this.crypto.randomToken();
    const row = await db.apiKey.create({
      data: {
        ...k,
        secretHash: this.crypto.sha256(secret),
        last4: secret.slice(-4),
        createdById: actor.id!,
        // Same clock as expiresAt, so a key's lifetime (used by rotate) is exact.
        createdAt: this.clock.now(),
      },
    });
    return { key: this.toSummary(row, null), secret };
  }

  private async findActiveOrThrow(db: Db, id: string, opts: { allowExpired?: boolean } = {}): Promise<ApiKey> {
    const key = await db.apiKey.findUnique({ where: { id } });
    if (!key) throw notFound('API key');
    const status = this.statusOf(key);
    if (status === 'revoked' || (status === 'expired' && !opts.allowExpired)) {
      throw apiError(409, 'INVALID_STATE', `This key is already ${status}`);
    }
    return key;
  }

  private async creatorEmails(ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const admins = await this.prisma.adminUser.findMany({ where: { id: { in: unique } }, select: { id: true, email: true } });
    return new Map(admins.map((a) => [a.id, a.email]));
  }

  private statusOf(k: ApiKey): ApiKeyStatus {
    if (k.revokedAt) return 'revoked';
    if (k.expiresAt && k.expiresAt <= this.clock.now()) return 'expired';
    return 'active';
  }

  private toSummary(k: ApiKey, createdBy: string | null): ApiKeySummary {
    return {
      id: k.id,
      label: k.label,
      type: k.type,
      maskedKey: `${prefixOf(k.type)}…${k.last4}`,
      scopes: k.scopes as ApiKeyScope[],
      status: this.statusOf(k),
      createdAt: k.createdAt.toISOString(),
      createdBy,
      expiresAt: k.expiresAt?.toISOString() ?? null,
      lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
      revokedAt: k.revokedAt?.toISOString() ?? null,
    };
  }
}

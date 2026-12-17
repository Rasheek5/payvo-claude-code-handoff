import { BlockList, isIPv6 } from 'node:net';
import { Injectable } from '@nestjs/common';
import type { MerchantAccount, MerchantApiKey } from '@payvo/db';
import type { MerchantApiKeyCreated, MerchantApiKeyView, MerchantKeyScope, PaymentMode, merchantApiKeyCreateSchema } from '@payvo/schemas';
import type { z } from 'zod';
import { AuditService, type Actor } from '../audit/audit.service.js';
import type { AccountScope } from '../common/account-scope.js';
import { Clock } from '../common/clock.js';
import { apiError, notFound } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MerchantAccountsService } from './merchant-accounts.service.js';
import { SecurityAlerts } from '../security/security-alerts.service.js';

type CreateInput = z.output<typeof merchantApiKeyCreateSchema>;
const ENTITY = 'MerchantApiKey';
/** Don't write lastUsedAt on every request: once a minute is precise enough. */
const LAST_USED_RESOLUTION_MS = 60_000;

/** `pvsk_live_…` / `pvsk_test_…`: secret keys for the public /v1 API. */
const prefixOf = (mode: PaymentMode) => `pvsk_${mode}_`;
const KEY_PATTERN = /^pvsk_(test|live)_[A-Za-z0-9_-]{43}$/;

/** A /v1 request: the key's account and mode, plus the key itself. */
export interface MerchantCaller extends AccountScope {
  keyId: string;
  scopes: MerchantKeyScope[];
  /** Null: any address. */
  allowedIps: BlockList | null;
}

/** The addresses a key accepts, or null for any. Entries were validated on the way in. */
export function ipAllowList(entries: string[]): BlockList | null {
  if (!entries.length) return null;
  const list = new BlockList();
  for (const entry of entries) {
    const [address, prefix] = entry.split('/');
    const type = isIPv6(address!) ? 'ipv6' : 'ipv4';
    if (prefix) list.addSubnet(address!, Number(prefix), type);
    else list.addAddress(address!, type);
  }
  return list;
}

/** Whether a request's address is on the list; IPv4-mapped IPv6 (::ffff:a.b.c.d) counts as IPv4. */
export function ipAllowed(list: BlockList | null, ip: string): boolean {
  if (!list) return true;
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  return v4 ? list.check(v4, 'ipv4') : list.check(ip, isIPv6(ip) ? 'ipv6' : 'ipv4');
}

/**
 * Merchant API keys, issued by Payvo staff or by the merchant's own team. Like platform keys, only
 * the SHA-256 of the 256-bit secret is stored and the plaintext is returned once.
 */
@Injectable()
export class MerchantApiKeysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly accounts: MerchantAccountsService,
    private readonly clock: Clock,
    private readonly alerts: SecurityAlerts,
  ) {}

  /** `staffNames: false` (the merchant's own view) shows keys issued by staff as "Payvo support". */
  async list(merchantId: string, { staffNames = true }: { staffNames?: boolean } = {}): Promise<MerchantApiKeyView[]> {
    await this.merchantOrThrow(merchantId);
    const keys = await this.prisma.merchantApiKey.findMany({ where: { merchantId }, include: { account: true }, orderBy: { createdAt: 'desc' } });
    const ids = [...new Set(keys.map((k) => k.createdById))];
    const [admins, users] = await Promise.all([
      this.prisma.adminUser.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } }),
      this.prisma.merchantUser.findMany({ where: { id: { in: ids }, merchantId }, select: { id: true, email: true } }),
    ]);
    const creators = new Map([
      ...admins.map((a) => [a.id, staffNames ? a.email : 'Payvo support'] as const),
      ...users.map((u) => [u.id, u.email] as const),
    ]);
    return keys.map((k) => toView(k, k.account, creators.get(k.createdById) ?? null));
  }

  /** Live keys only for approved merchants (CLAUDE.md: billing and live traffic start after approval). */
  async create(actor: Actor, merchantId: string, input: CreateInput, meta: RequestMeta): Promise<MerchantApiKeyCreated> {
    const merchant = await this.merchantOrThrow(merchantId);
    if (input.mode === 'live' && merchant.status !== 'APPROVED') {
      throw apiError(409, 'MERCHANT_NOT_APPROVED', 'Live keys can only be issued to approved merchants');
    }
    const secret = prefixOf(input.mode) + this.crypto.randomToken();
    const created = await this.prisma.$transaction(async (tx) => {
      const account = await this.accounts.resolve(tx, merchantId, input.accountId);
      const row = await tx.merchantApiKey.create({
        data: {
          merchantId,
          accountId: account.id,
          label: input.label,
          mode: input.mode,
          secretHash: this.crypto.sha256(secret),
          last4: secret.slice(-4),
          scopes: input.scopes,
          allowedIps: input.allowedIps,
          createdById: actor.id!,
          createdAt: this.clock.now(),
        },
      });
      await this.audit.record(
        { actor, merchantId, action: 'merchant.api_key_created', entityType: ENTITY, entityId: row.id, after: { merchantId, accountId: account.id, label: input.label, mode: input.mode, scopes: input.scopes, allowedIps: input.allowedIps }, meta },
        tx,
      );
      return { key: toView(row, account, null), secret };
    });
    if (input.mode === 'live') {
      await this.alerts.raise('live_key_issued', {
        subject: created.key.id,
        merchantId,
        entityType: ENTITY,
        entityId: created.key.id,
        facts: { key: 'Merchant live key', label: input.label, issuedBy: actor.type === 'MERCHANT_USER' ? 'Merchant team' : 'Payvo staff' },
      });
    }
    return created;
  }

  async revoke(actor: Actor, merchantId: string, id: string, meta: RequestMeta): Promise<MerchantApiKeyView> {
    return this.prisma.$transaction(async (tx) => {
      const key = await tx.merchantApiKey.findFirst({ where: { id, merchantId } });
      if (!key) throw notFound('API key');
      if (key.revokedAt) throw apiError(409, 'INVALID_STATE', 'This key is already revoked');
      const row = await tx.merchantApiKey.update({ where: { id }, data: { revokedAt: this.clock.now(), revokedById: actor.id }, include: { account: true } });
      await this.audit.record({ actor, merchantId, action: 'merchant.api_key_revoked', entityType: ENTITY, entityId: id, after: { merchantId, label: key.label }, meta }, tx);
      return toView(row, row.account, null);
    });
  }

  /**
   * Resolves a presented secret to its merchant account, or null. Live keys stop working the moment the
   * merchant is no longer APPROVED.
   */
  async authenticate(secret: string): Promise<MerchantCaller | null> {
    if (!KEY_PATTERN.test(secret)) return null;
    const key = await this.prisma.merchantApiKey.findUnique({
      where: { secretHash: this.crypto.sha256(secret) },
      include: { merchant: { select: { status: true } } },
    });
    if (!key || key.revokedAt) return null;
    if (key.mode === 'live' && key.merchant.status !== 'APPROVED') return null;
    const now = this.clock.now();
    if (!key.lastUsedAt || now.getTime() - key.lastUsedAt.getTime() > LAST_USED_RESOLUTION_MS) {
      await this.prisma.merchantApiKey.update({ where: { id: key.id }, data: { lastUsedAt: now } });
    }
    return {
      merchantId: key.merchantId,
      accountId: key.accountId,
      mode: key.mode,
      keyId: key.id,
      scopes: key.scopes as MerchantKeyScope[],
      allowedIps: ipAllowList(key.allowedIps),
    };
  }

  private async merchantOrThrow(id: string) {
    const merchant = await this.prisma.merchant.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!merchant) throw notFound('Merchant');
    return merchant;
  }
}

function toView(k: MerchantApiKey, account: Pick<MerchantAccount, 'id' | 'name'>, createdBy: string | null): MerchantApiKeyView {
  return {
    id: k.id,
    label: k.label,
    mode: k.mode,
    maskedKey: `${prefixOf(k.mode)}…${k.last4}`,
    account: { id: account.id, name: account.name },
    scopes: k.scopes as MerchantKeyScope[],
    allowedIps: k.allowedIps,
    status: k.revokedAt ? 'revoked' : 'active',
    createdAt: k.createdAt.toISOString(),
    createdBy,
    lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
  };
}

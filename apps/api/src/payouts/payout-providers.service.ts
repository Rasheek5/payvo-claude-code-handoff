import { Inject, Injectable } from '@nestjs/common';
import { Prisma, type PaymentMode, type PayoutProvider } from '@payvo/db';
import {
  PAYOUT_ADAPTER_INFO,
  type Currency,
  type PayoutAdapterId,
  type PayoutDefaultInput,
  type PayoutProviderList,
  type PayoutProviderView,
  type payoutProviderCreateSchema,
  type payoutProviderUpdateSchema,
} from '@payvo/schemas';
import type { z } from 'zod';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { apiError, notFound } from '../common/errors.js';
import { publicId } from '../common/ids.js';
import type { RequestMeta } from '../common/request-meta.js';
import { ENV, type Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SecretBox } from '../secrets/secret-box.service.js';
import type { PayoutAdapter, PayoutCredentials } from './adapters/payout-adapter.js';
import { PayoutAdapterRegistry } from './adapters/payout-adapter-registry.js';

type CreateInput = z.output<typeof payoutProviderCreateSchema>;
type UpdateInput = z.output<typeof payoutProviderUpdateSchema>;

const ENTITY = 'PayoutProvider';
/** SecretBox contexts bind each ciphertext to its provider and field. */
export const credentialsContext = (id: string) => `PayoutProvider:${id}:credentials`;
export const webhookContext = (id: string) => `PayoutProvider:${id}:webhookSecret`;

/** A provider ready to call: decrypted credentials stay in memory for the call only. */
export interface OpenProvider {
  row: PayoutProvider;
  adapter: PayoutAdapter;
  credentials: PayoutCredentials;
}

/**
 * Payout providers (owner decision 2026-12-13): Payvo Finance sets up how settlements are paid,
 * like vendors. Secrets are encrypted before they're stored and never returned; only the
 * non-secret fields come back as a hint. No default for a mode and currency = manual transfer.
 */
@Injectable()
export class PayoutProvidersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adapters: PayoutAdapterRegistry,
    private readonly box: SecretBox,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async list(): Promise<PayoutProviderList> {
    const [providers, defaults] = await Promise.all([
      this.prisma.payoutProvider.findMany({ orderBy: { createdAt: 'asc' } }),
      this.prisma.payoutDefault.findMany({ include: { provider: { select: { id: true, name: true } } }, orderBy: [{ mode: 'asc' }, { currency: 'asc' }] }),
    ]);
    return {
      data: providers.map((p) => this.toView(p)),
      defaults: defaults.map((d) => ({ mode: d.mode, currency: d.currency as Currency, provider: d.provider })),
    };
  }

  async create(actor: Actor, body: CreateInput, meta: RequestMeta): Promise<PayoutProviderView> {
    const info = PAYOUT_ADAPTER_INFO[body.adapter];
    if (info.testOnly && body.mode === 'live') throw invalid('mode', `${info.name} can only pay test settlements`);
    const unsupported = body.currencies.filter((c) => !info.currencies.includes(c));
    if (unsupported.length) throw invalid('currencies', `${info.name} can't pay out ${unsupported.join(', ')}`);

    // Keep only the adapter's own fields, so nothing unexpected is stored.
    const credentials = Object.fromEntries(info.fields.map((f) => [f.key, body.credentials[f.key]?.trim() ?? '']));
    const missing = info.fields.find((f) => !credentials[f.key]);
    if (missing) throw invalid(`credentials.${missing.key}`, `Add the ${missing.label.toLowerCase()}`);
    const formatError = this.adapters.get(body.adapter).validateCredentials(credentials, body.mode);
    if (formatError) throw apiError(422, 'CREDENTIAL_FORMAT', formatError);

    const id = publicId('pop');
    const hint = info.fields.filter((f) => !f.secret).map((f) => credentials[f.key]).join(' · ') || null;
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.payoutProvider.create({
          data: {
            id,
            name: body.name,
            adapter: body.adapter,
            mode: body.mode,
            currencies: body.currencies,
            credentialsSealed: this.box.seal(JSON.stringify(credentials), credentialsContext(id)),
            credentialHint: hint,
            webhookSecretSealed: body.webhookSecret ? this.box.seal(body.webhookSecret, webhookContext(id)) : null,
            createdById: actor.id!,
          },
        });
        await this.audit.record({ actor, action: 'payout_provider.created', entityType: ENTITY, entityId: id, after: { name: body.name, adapter: body.adapter, mode: body.mode, currencies: body.currencies }, meta }, tx);
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw invalid('name', 'A payout provider with this name exists');
      throw e;
    }
    return this.toView(await this.find(id));
  }

  /** Deactivating a provider also clears the defaults that point to it (those currencies go back to manual). */
  async update(actor: Actor, id: string, body: UpdateInput, meta: RequestMeta): Promise<PayoutProviderView> {
    const before = await this.find(id);
    const info = PAYOUT_ADAPTER_INFO[before.adapter as PayoutAdapterId];
    const unsupported = body.currencies?.filter((c) => !info.currencies.includes(c)) ?? [];
    if (unsupported.length) throw invalid('currencies', `${info.name} can't pay out ${unsupported.join(', ')}`);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.payoutProvider.update({ where: { id }, data: body });
        const dropped = body.active === false ? {} : body.currencies ? { currency: { notIn: body.currencies } } : null;
        if (dropped) await tx.payoutDefault.deleteMany({ where: { providerId: id, ...dropped } });
        await this.audit.record({ actor, action: 'payout_provider.updated', entityType: ENTITY, entityId: id, before: { name: before.name, currencies: before.currencies, active: before.active }, after: body, meta }, tx);
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw invalid('name', 'A payout provider with this name exists');
      throw e;
    }
    return this.toView(await this.find(id));
  }

  async setDefault(actor: Actor, body: PayoutDefaultInput, meta: RequestMeta): Promise<PayoutProviderList> {
    const key = { mode: body.mode, currency: body.currency };
    if (body.providerId) await this.usable(body.providerId, body.mode, body.currency);
    await this.prisma.$transaction(async (tx) => {
      if (body.providerId) await tx.payoutDefault.upsert({ where: { mode_currency: key }, create: { ...key, providerId: body.providerId }, update: { providerId: body.providerId } });
      else await tx.payoutDefault.deleteMany({ where: key });
      await this.audit.record({ actor, action: 'payout_provider.default_set', entityType: ENTITY, entityId: body.providerId ?? 'manual', after: body, meta }, tx);
    });
    return this.list();
  }

  /** A provider that may pay a settlement in this mode and currency, decrypted for the call. */
  async usable(id: string, mode: PaymentMode, currency: string): Promise<OpenProvider> {
    const row = await this.find(id);
    if (!row.active) throw apiError(409, 'INVALID_STATE', `${row.name} is inactive`);
    if (row.mode !== mode) throw apiError(409, 'INVALID_STATE', `${row.name} pays ${row.mode} settlements only`);
    if (!row.currencies.includes(currency)) throw apiError(409, 'INVALID_STATE', `${row.name} isn't set up for ${currency}`);
    return this.open(row);
  }

  /** Any provider, active or not: transfers already sent through it still need status checks. */
  open(row: PayoutProvider): OpenProvider {
    return {
      row,
      adapter: this.adapters.get(row.adapter as PayoutAdapterId),
      credentials: JSON.parse(this.box.open(row.credentialsSealed, credentialsContext(row.id))) as PayoutCredentials,
    };
  }

  webhookSecret(row: PayoutProvider): string | null {
    return row.webhookSecretSealed ? this.box.open(row.webhookSecretSealed, webhookContext(row.id)) : null;
  }

  async find(id: string): Promise<PayoutProvider> {
    const row = await this.prisma.payoutProvider.findUnique({ where: { id } });
    if (!row) throw notFound('Payout provider');
    return row;
  }

  private toView(p: PayoutProvider): PayoutProviderView {
    return {
      id: p.id,
      name: p.name,
      adapter: p.adapter as PayoutAdapterId,
      mode: p.mode,
      currencies: p.currencies as Currency[],
      active: p.active,
      credentialHint: p.credentialHint,
      hasWebhookSecret: !!p.webhookSecretSealed,
      webhookUrl: `${this.env.API_PUBLIC_URL.replace(/\/$/, '')}/webhooks/payouts/${p.id}`,
      createdAt: p.createdAt.toISOString(),
    };
  }
}

const invalid = (path: string, message: string) => apiError(400, 'VALIDATION_FAILED', message, { issues: [{ path, message }] });

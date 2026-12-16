import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { WebhookEndpoint } from '@payvo/db';
import type { WebhookEndpointCreated, WebhookEndpointView, WebhookEventType, webhookEndpointCreateSchema } from '@payvo/schemas';
import type { z } from 'zod';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { apiError, notFound } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { ENV, type Env } from '../config/env.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SecretBox } from '../secrets/secret-box.service.js';
import { endpointUrlProblem } from './endpoint-url.js';

type CreateInput = z.output<typeof webhookEndpointCreateSchema>;
const ENTITY = 'WebhookEndpoint';
const SECRET_PREFIX = 'whsec_';
export const endpointSecretContext = (id: string) => `${ENTITY}:${id}:secret`;

/** Merchant webhook endpoints (admin-managed until the merchant dashboard). Signing secrets are encrypted and shown once. */
@Injectable()
export class WebhookEndpointsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly box: SecretBox,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async list(merchantId: string): Promise<WebhookEndpointView[]> {
    await this.merchantOrThrow(merchantId);
    const rows = await this.prisma.webhookEndpoint.findMany({ where: { merchantId }, orderBy: { createdAt: 'desc' } });
    return rows.map(toView);
  }

  async create(actor: Actor, merchantId: string, input: CreateInput, meta: RequestMeta): Promise<WebhookEndpointCreated> {
    await this.merchantOrThrow(merchantId);
    const problem = endpointUrlProblem(input.url, this.env.NODE_ENV === 'production');
    if (problem) throw apiError(400, 'VALIDATION_FAILED', problem, { issues: [{ path: 'url', message: problem }] });

    const id = randomUUID();
    const secret = SECRET_PREFIX + this.crypto.randomToken();
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.webhookEndpoint.create({
        data: {
          id,
          merchantId,
          mode: input.mode,
          url: input.url,
          events: input.events,
          description: input.description,
          encryptedSecret: this.box.seal(secret, endpointSecretContext(id)),
          secretLast4: secret.slice(-4),
          createdById: actor.id!,
        },
      });
      await this.audit.record(
        { actor, merchantId, action: 'webhook_endpoint.created', entityType: ENTITY, entityId: id, after: { merchantId, url: input.url, mode: input.mode, events: input.events }, meta },
        tx,
      );
      return { endpoint: toView(row), secret };
    });
  }

  async setEnabled(actor: Actor, merchantId: string, id: string, enabled: boolean, meta: RequestMeta): Promise<WebhookEndpointView> {
    return this.prisma.$transaction(async (tx) => {
      const ep = await tx.webhookEndpoint.findFirst({ where: { id, merchantId } });
      if (!ep) throw notFound('Webhook endpoint');
      const row = await tx.webhookEndpoint.update({ where: { id }, data: { enabled } });
      await this.audit.record(
        { actor, merchantId, action: 'webhook_endpoint.updated', entityType: ENTITY, entityId: id, before: { enabled: ep.enabled }, after: { enabled }, meta },
        tx,
      );
      return toView(row);
    });
  }

  /** Deletes the endpoint and its delivery history. Pending deliveries are dropped. */
  async remove(actor: Actor, merchantId: string, id: string, meta: RequestMeta): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const ep = await tx.webhookEndpoint.findFirst({ where: { id, merchantId } });
      if (!ep) throw notFound('Webhook endpoint');
      await tx.webhookEndpoint.delete({ where: { id } });
      await this.audit.record({ actor, merchantId, action: 'webhook_endpoint.deleted', entityType: ENTITY, entityId: id, before: { merchantId, url: ep.url }, meta }, tx);
    });
  }

  private async merchantOrThrow(id: string) {
    if (!(await this.prisma.merchant.findUnique({ where: { id }, select: { id: true } }))) throw notFound('Merchant');
  }
}

function toView(e: WebhookEndpoint): WebhookEndpointView {
  return {
    id: e.id,
    url: e.url,
    mode: e.mode,
    events: e.events as WebhookEventType[],
    description: e.description,
    enabled: e.enabled,
    maskedSecret: `${SECRET_PREFIX}…${e.secretLast4}`,
    createdAt: e.createdAt.toISOString(),
  };
}

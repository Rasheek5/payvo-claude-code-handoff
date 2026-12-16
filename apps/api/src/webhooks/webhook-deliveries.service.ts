import { Injectable } from '@nestjs/common';
import type { Prisma } from '@payvo/db';
import type { DeliveryPage, DeliveryQuery, DeliveryView, WebhookEventType } from '@payvo/schemas';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { apiError, notFound } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService } from '../prisma/prisma.service.js';

const INCLUDE = {
  event: { select: { type: true, mode: true } },
  endpoint: { select: { url: true, merchant: { select: { id: true, legalName: true } } } },
} as const;
type Row = Prisma.WebhookDeliveryGetPayload<{ include: typeof INCLUDE }>;

/** Webhooks screens (admin, and each merchant's own): delivery log and manual retry. */
@Injectable()
export class WebhookDeliveriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  async list(q: DeliveryQuery): Promise<DeliveryPage> {
    const rows = await this.prisma.webhookDelivery.findMany({
      where: { ...(q.status ? { status: q.status } : {}), ...(q.merchantId ? { merchantId: q.merchantId } : {}) },
      include: INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, q.limit);
    return { data: page.map(toView), nextCursor: rows.length > q.limit ? page.at(-1)!.id : null };
  }

  /** Puts a failed delivery back in the queue with a fresh retry schedule. `merchantId` limits it to that merchant's. */
  async retry(actor: Actor, id: string, meta: RequestMeta, merchantId?: string): Promise<DeliveryView> {
    return this.prisma.$transaction(async (tx) => {
      const d = await tx.webhookDelivery.findFirst({ where: { id, ...(merchantId ? { merchantId } : {}) }, include: INCLUDE });
      if (!d) throw notFound('Delivery');
      if (d.status !== 'failed') throw apiError(409, 'INVALID_STATE', 'Only failed deliveries can be retried');
      const row = await tx.webhookDelivery.update({
        where: { id },
        data: { status: 'pending', attempts: 0, nextAttemptAt: this.clock.now() },
        include: INCLUDE,
      });
      await this.audit.record({ actor, merchantId: d.merchantId, action: 'webhook_delivery.retried', entityType: 'WebhookDelivery', entityId: id, after: { eventId: d.eventId }, meta }, tx);
      return toView(row);
    });
  }
}

function toView(d: Row): DeliveryView {
  return {
    id: d.id,
    eventId: d.eventId,
    eventType: d.event.type as WebhookEventType,
    mode: d.event.mode,
    merchant: d.endpoint.merchant,
    endpointUrl: d.endpoint.url,
    status: d.status,
    attempts: d.attempts,
    lastStatusCode: d.lastStatusCode,
    lastError: d.lastError,
    nextAttemptAt: d.nextAttemptAt?.toISOString() ?? null,
    deliveredAt: d.deliveredAt?.toISOString() ?? null,
    createdAt: d.createdAt.toISOString(),
  };
}

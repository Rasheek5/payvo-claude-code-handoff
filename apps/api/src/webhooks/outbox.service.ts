import { Injectable } from '@nestjs/common';
import type { PaymentMode, WebhookEventPayload, WebhookEventType } from '@payvo/schemas';
import { Clock } from '../common/clock.js';
import { publicId } from '../common/ids.js';
import type { Db } from '../prisma/prisma.service.js';

export interface OutboxMessage<T> {
  merchantId: string;
  mode: PaymentMode;
  type: WebhookEventType;
  data: T;
  /** Dev Sandbox test event: deliver to this endpoint only, whatever it subscribes to. */
  endpointId?: string;
}

/**
 * Transactional outbox. Call `emit` with the same transaction that makes the change: the event
 * and one pending delivery per subscribed endpoint commit together with it, or not at all.
 * WebhookDispatcher sends them afterwards.
 */
@Injectable()
export class OutboxService {
  constructor(private readonly clock: Clock) {}

  async emit<T>(tx: Db, msg: OutboxMessage<T>): Promise<string> {
    const now = this.clock.now();
    const id = publicId('evt');
    const payload: WebhookEventPayload<T> = { id, object: 'event', type: msg.type, mode: msg.mode, createdAt: now.toISOString(), data: msg.data };
    await tx.outboxEvent.create({
      data: { id, merchantId: msg.merchantId, mode: msg.mode, type: msg.type, payload: JSON.parse(JSON.stringify(payload)), createdAt: now },
    });
    const endpoints = await tx.webhookEndpoint.findMany({
      where: { merchantId: msg.merchantId, mode: msg.mode, ...(msg.endpointId ? { id: msg.endpointId } : { enabled: true, events: { has: msg.type } }) },
      select: { id: true },
    });
    if (endpoints.length) {
      await tx.webhookDelivery.createMany({
        data: endpoints.map((e) => ({ eventId: id, endpointId: e.id, merchantId: msg.merchantId, nextAttemptAt: now, createdAt: now })),
      });
    }
    return id;
  }
}

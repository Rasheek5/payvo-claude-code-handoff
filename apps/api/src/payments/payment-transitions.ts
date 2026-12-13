import { Injectable } from '@nestjs/common';
import type { Prisma } from '@payvo/db';
import { canTransition, type PaymentStatus, type WebhookEventType } from '@payvo/schemas';
import type { Db } from '../prisma/prisma.service.js';
import { OutboxService } from '../webhooks/outbox.service.js';
import { toPaymentView } from './payment-views.js';

/** Statuses merchants hear about. `pending` is the starting state of every routed payment, so it has no event. */
const EVENT_FOR: Partial<Record<PaymentStatus, WebhookEventType>> = {
  processing: 'payment.processing',
  succeeded: 'payment.succeeded',
  failed: 'payment.failed',
  canceled: 'payment.canceled',
};

/**
 * The one place payment status changes. Enforces the state machine (forward-only) with a
 * compare-and-set on the current status, and writes the merchant event to the outbox in the
 * same transaction.
 */
@Injectable()
export class PaymentTransitions {
  constructor(private readonly outbox: OutboxService) {}

  /** Returns false (and changes nothing) when the move is not allowed or someone else moved first. */
  async apply(
    tx: Db,
    payment: { id: string; status: PaymentStatus },
    to: PaymentStatus,
    data: Omit<Prisma.PaymentUncheckedUpdateManyInput, 'status'> = {},
  ): Promise<boolean> {
    if (!canTransition(payment.status, to)) return false;
    const { count } = await tx.payment.updateMany({ where: { id: payment.id, status: payment.status }, data: { ...data, status: to } });
    if (count === 0) return false;
    const type = EVENT_FOR[to];
    if (type) {
      const updated = await tx.payment.findUniqueOrThrow({ where: { id: payment.id }, include: { vendor: { select: { adapter: true } } } });
      await this.outbox.emit(tx, { merchantId: updated.merchantId, mode: updated.mode, type, data: toPaymentView(updated) });
    }
    return true;
  }
}

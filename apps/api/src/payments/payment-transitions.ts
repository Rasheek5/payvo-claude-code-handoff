import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@payvo/db';
import { canTransition, type PaymentStatus, type WebhookEventType } from '@payvo/schemas';
import { toCheckoutSessionView } from '../checkout/checkout-views.js';
import { Clock } from '../common/clock.js';
import { InvoiceSettlement } from '../billing/invoice-settlement.js';
import { ENV, type Env } from '../config/env.js';
import type { Db } from '../prisma/prisma.service.js';
import { OutboxService } from '../webhooks/outbox.service.js';
import { toPaymentView } from './payment-views.js';

/** Statuses merchants hear about. `pending` is the starting state of every routed payment, so it has no event. */
const EVENT_FOR: Partial<Record<PaymentStatus, WebhookEventType>> = {
  in_review: 'payment.in_review',
  processing: 'payment.processing',
  succeeded: 'payment.succeeded',
  failed: 'payment.failed',
  canceled: 'payment.canceled',
};

/**
 * The one place payment status changes. Enforces the state machine (forward-only) with a
 * compare-and-set on the current status, and writes the merchant event to the outbox in the
 * same transaction. A succeeded payment completes its checkout session, if it has one, and
 * that pays the Payvo invoice the session was collecting, if any.
 */
@Injectable()
export class PaymentTransitions {
  constructor(
    private readonly outbox: OutboxService,
    private readonly invoices: InvoiceSettlement,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Returns false (and changes nothing) when the move is not allowed or someone else moved first. */
  async apply(
    tx: Db,
    payment: { id: string; status: PaymentStatus },
    to: PaymentStatus,
    data: Omit<Prisma.PaymentUncheckedUpdateManyInput, 'status'> = {},
  ): Promise<boolean> {
    if (!canTransition(payment.status, to)) return false;
    const stamp = to === 'succeeded' ? { succeededAt: this.clock.now() } : {};
    const { count } = await tx.payment.updateMany({ where: { id: payment.id, status: payment.status }, data: { ...data, ...stamp, status: to } });
    if (count === 0) return false;
    const type = EVENT_FOR[to];
    if (type) {
      const updated = await tx.payment.findUniqueOrThrow({ where: { id: payment.id }, include: { vendor: { select: { adapter: true } } } });
      await this.outbox.emit(tx, { merchantId: updated.merchantId, mode: updated.mode, type, data: toPaymentView(updated) });
      if (to === 'succeeded' && updated.checkoutSessionId) await this.completeSession(tx, updated.checkoutSessionId, updated.id);
    }
    return true;
  }

  /**
   * First successful payment completes the session, even after it expired: the money moved, so
   * the merchant must fulfil. A later success in the same session (customer paid twice) keeps
   * the first one; the merchant sees both payment.succeeded events and refunds the extra one.
   */
  private async completeSession(tx: Db, sessionId: string, paymentId: string) {
    const { count } = await tx.checkoutSession.updateMany({
      where: { id: sessionId, paymentId: null },
      data: { status: 'complete', paymentId, completedAt: this.clock.now() },
    });
    if (count === 0) return;
    const session = await tx.checkoutSession.findUniqueOrThrow({ where: { id: sessionId } });
    if (session.invoiceId) await this.invoices.markPaid(tx, session.invoiceId, { via: 'checkout', paymentId, paidAt: this.clock.now() });
    await this.outbox.emit(tx, {
      merchantId: session.merchantId,
      mode: session.mode,
      type: 'checkout.session.completed',
      data: toCheckoutSessionView(session, this.env.CHECKOUT_APP_URL),
    });
  }
}

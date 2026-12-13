import { Injectable } from '@nestjs/common';
import type { Prisma } from '@payvo/db';
import { Clock } from '../common/clock.js';
import type { Db } from '../prisma/prisma.service.js';
import { OutboxService } from '../webhooks/outbox.service.js';
import { toRefundView } from './refund-views.js';

type FinalRefundStatus = 'succeeded' | 'failed';

/**
 * The one place a refund leaves `pending`: compare-and-set on the status, the merchant event in
 * the same transaction, and a failed refund gives its amount back to the payment so it can be
 * refunded again. Provided by PaymentsModule: vendor webhooks (payments) end refunds too.
 */
@Injectable()
export class RefundTransitions {
  constructor(
    private readonly outbox: OutboxService,
    private readonly clock: Clock,
  ) {}

  /** Returns false when the refund is no longer pending (someone else finished it). */
  async finish(
    tx: Db,
    refundId: string,
    to: FinalRefundStatus,
    data: Pick<Prisma.RefundUncheckedUpdateManyInput, 'failureCode' | 'failureMessage' | 'vendorReference'> = {},
  ): Promise<boolean> {
    const stamp = to === 'succeeded' ? { succeededAt: this.clock.now() } : {};
    const { count } = await tx.refund.updateMany({
      where: { id: refundId, status: 'pending' },
      data: { ...data, ...stamp, status: to, nextAttemptAt: null },
    });
    if (count === 0) return false;
    const refund = await tx.refund.findUniqueOrThrow({ where: { id: refundId } });
    if (to === 'failed') await tx.payment.update({ where: { id: refund.paymentId }, data: { amountRefunded: { decrement: refund.amount } } });
    await this.outbox.emit(tx, { merchantId: refund.merchantId, mode: refund.mode, type: `refund.${to}`, data: toRefundView(refund) });
    return true;
  }
}

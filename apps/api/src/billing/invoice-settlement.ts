import { Injectable } from '@nestjs/common';
import type { InvoicePaidVia } from '@payvo/db';
import { PAST_DUE_AFTER_DAYS } from '@payvo/schemas';
import { AuditService, SYSTEM, type Actor } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import type { RequestMeta } from '../common/request-meta.js';
import type { Db } from '../prisma/prisma.service.js';
import { addDays } from '../common/dates.js';

export interface InvoicePayment {
  via: InvoicePaidVia;
  paidAt: Date;
  paymentId?: string;
  reference?: string;
}

/**
 * Closes invoices, inside the caller's transaction. Used by admins (mark paid, void) and by
 * PaymentTransitions when an invoice's checkout session completes, so it is provided by the
 * payments module and has no dependencies on the rest of billing.
 */
@Injectable()
export class InvoiceSettlement {
  constructor(
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /** Compare-and-set open -> paid. False when the invoice was no longer open. */
  async markPaid(tx: Db, invoiceId: string, p: InvoicePayment, actor: Actor = SYSTEM, meta?: RequestMeta): Promise<boolean> {
    const { count } = await tx.invoice.updateMany({
      where: { id: invoiceId, status: 'open' },
      data: { status: 'paid', paidAt: p.paidAt, paidVia: p.via, paymentId: p.paymentId ?? null, paidReference: p.reference ?? null },
    });
    if (count === 0) return false;
    const merchantId = await this.closed(tx, invoiceId);
    await this.audit.record(
      { actor, merchantId, action: 'invoice.paid', entityType: 'Invoice', entityId: invoiceId, after: { via: p.via, paymentId: p.paymentId ?? null, reference: p.reference ?? null }, meta },
      tx,
    );
    return true;
  }

  /** Compare-and-set open -> void. False when the invoice was no longer open. */
  async void(tx: Db, invoiceId: string, reason: string, actor: Actor, meta?: RequestMeta): Promise<boolean> {
    const { count } = await tx.invoice.updateMany({ where: { id: invoiceId, status: 'open' }, data: { status: 'void', voidedAt: this.clock.now(), voidReason: reason } });
    if (count === 0) return false;
    const merchantId = await this.closed(tx, invoiceId);
    await this.audit.record({ actor, merchantId, action: 'invoice.voided', entityType: 'Invoice', entityId: invoiceId, after: { reason }, meta }, tx);
    return true;
  }

  /**
   * An invoice left `open`: stop its other pay pages and lift Past Due if nothing else is that late.
   * Returns the invoice's merchant.
   */
  private async closed(tx: Db, invoiceId: string): Promise<string> {
    await tx.checkoutSession.updateMany({ where: { invoiceId, status: 'open' }, data: { status: 'expired' } });
    const { subscriptionId, merchantId } = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { subscriptionId: true, merchantId: true } });
    const stillLate = await tx.invoice.count({
      where: { subscriptionId, status: 'open', dueAt: { lte: addDays(this.clock.now(), -PAST_DUE_AFTER_DAYS) } },
    });
    if (stillLate) return merchantId;
    const { count } = await tx.subscription.updateMany({ where: { id: subscriptionId, status: 'past_due' }, data: { status: 'active', pastDueAt: null } });
    if (count) {
      await this.audit.record({ actor: SYSTEM, merchantId, action: 'subscription.reactivated', entityType: 'Subscription', entityId: subscriptionId, after: { status: 'active' } }, tx);
    }
    return merchantId;
  }
}

import { Injectable } from '@nestjs/common';
import type { VendorAdapterId } from '@payvo/schemas';
import { Clock } from '../common/clock.js';
import { apiError, notFound } from '../common/errors.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AdapterRegistry } from '../vendors/adapters/adapter-registry.js';
import { VendorSecrets } from '../vendors/vendor-secrets.service.js';
import { RefundTransitions } from '../refunds/refund-transitions.js';
import type { Db } from '../prisma/prisma.service.js';
import type { VendorEvent } from '../vendors/adapters/vendor-adapter.js';
import { PaymentTransitions } from './payment-transitions.js';

export type VendorWebhookResult =
  | 'applied'
  | 'ignored_transition'
  | 'failure_recorded'
  | 'unknown_payment'
  | 'unknown_refund'
  | 'no_change'
  | 'duplicate'
  | 'unhandled_type';

/**
 * POST /webhooks/vendors/:slug. Verifies the signature against each active credential's webhook
 * secret, stores the vendor event id once (vendors retry; duplicates are acknowledged and
 * skipped), and moves the payment (PaymentTransitions) or refund (RefundTransitions) forward.
 */
@Injectable()
export class VendorWebhooksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adapters: AdapterRegistry,
    private readonly secrets: VendorSecrets,
    private readonly transitions: PaymentTransitions,
    private readonly refunds: RefundTransitions,
    private readonly clock: Clock,
  ) {}

  async handle(slug: string, rawBody: string, headers: Record<string, string | undefined>): Promise<VendorWebhookResult> {
    const vendor = await this.prisma.vendor.findUnique({ where: { slug }, select: { id: true, adapter: true } });
    if (!vendor) throw notFound('Vendor');
    const adapter = this.adapters.get(vendor.adapter as VendorAdapterId);
    const now = this.clock.now();
    const secrets = await this.secrets.webhookSecrets(vendor.id);
    if (!secrets.some((secret) => adapter.verifyWebhookSignature({ rawBody, headers, secret, now }))) {
      throw apiError(400, 'WEBHOOK_SIGNATURE_INVALID', 'Signature verification failed');
    }

    const event = adapter.parseWebhook(rawBody, headers);
    if (!event) return 'unhandled_type';

    return this.prisma.$transaction(async (tx) => {
      // ON CONFLICT DO NOTHING: an insert error would abort the transaction.
      const { count } = await tx.vendorWebhookEvent.createMany({
        data: [{ vendorId: vendor.id, eventId: event.eventId, type: event.type, result: 'processing', receivedAt: now }],
        skipDuplicates: true,
      });
      if (count === 0) return 'duplicate';
      if (event.object === 'refund') return this.applyRefund(tx, vendor.id, event);

      const payment = await tx.payment.findUnique({
        where: { vendorId_vendorReference: { vendorId: vendor.id, vendorReference: event.vendorReference } },
        select: { id: true, status: true },
      });
      let result: VendorWebhookResult;
      if (!payment) result = 'unknown_payment';
      else if (event.status && event.status !== payment.status) {
        const failure = event.status === 'failed' && event.failure ? { failureCode: event.failure.code, failureMessage: event.failure.message } : {};
        result = (await this.transitions.apply(tx, payment, event.status, failure)) ? 'applied' : 'ignored_transition';
      } else if (event.failure && payment.status === 'pending') {
        // A failed attempt the customer can retry: keep the reason for support, no status change.
        await tx.payment.update({ where: { id: payment.id }, data: { failureCode: event.failure.code, failureMessage: event.failure.message } });
        result = 'failure_recorded';
      } else result = 'no_change';

      await tx.vendorWebhookEvent.update({
        where: { vendorId_eventId: { vendorId: vendor.id, eventId: event.eventId } },
        data: { result, paymentId: payment?.id ?? null },
      });
      return result;
    });
  }

  /** Refund events end a pending refund; a refund the vendor reports before Payvo stored its id is left to RefundJobs' sync. */
  private async applyRefund(tx: Db, vendorId: string, event: Extract<VendorEvent, { object: 'refund' }>): Promise<VendorWebhookResult> {
    const refund = await tx.refund.findUnique({ where: { vendorId_vendorReference: { vendorId, vendorReference: event.vendorReference } }, select: { id: true } });
    let result: VendorWebhookResult;
    if (!refund) result = 'unknown_refund';
    else if (event.status === 'succeeded' || event.status === 'failed') {
      const failure = event.status === 'failed' ? { failureCode: event.failure?.code ?? 'refund_failed', failureMessage: event.failure?.message ?? 'The refund failed' } : {};
      result = (await this.refunds.finish(tx, refund.id, event.status, failure)) ? 'applied' : 'ignored_transition';
    } else result = 'no_change';
    await tx.vendorWebhookEvent.update({ where: { vendorId_eventId: { vendorId, eventId: event.eventId } }, data: { result } });
    return result;
  }
}

import { Injectable, Logger } from '@nestjs/common';
import type { Currency, PaymentMethod, RouteResolution, VendorAdapterId } from '@payvo/schemas';
import type { Payment } from '@payvo/db';
import { Clock } from '../common/clock.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SecretBox } from '../secrets/secret-box.service.js';
import { AdapterRegistry } from '../vendors/adapters/adapter-registry.js';
import type { VendorPaymentResult } from '../vendors/adapters/vendor-adapter.js';
import { VendorSecrets } from '../vendors/vendor-secrets.service.js';
import { PaymentTransitions } from './payment-transitions.js';
import { computeVendorFee } from './vendor-fee.js';

type Candidate = RouteResolution['candidates'][number];
export const clientSecretContext = (paymentId: string) => `Payment:${paymentId}:clientSecret`;

/**
 * Sends a stored payment to its vendors in routing order. Vendor calls happen outside database
 * transactions; each outcome is then recorded in its own short transaction.
 *
 * Fallback rule: move to the next vendor only on errors another vendor could avoid (network,
 * 5xx, rate limit, our credentials). A rejection of the payment itself fails it right away.
 */
@Injectable()
export class PaymentProcessor {
  private readonly logger = new Logger(PaymentProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly adapters: AdapterRegistry,
    private readonly secrets: VendorSecrets,
    private readonly transitions: PaymentTransitions,
    private readonly box: SecretBox,
    private readonly clock: Clock,
  ) {}

  /** `mandateReference`: the vendor's mandate id when charging an eGIRO / NACH mandate. */
  async process(payment: Payment, candidates: Candidate[], mandateReference: string | null = null): Promise<void> {
    for (const candidate of candidates) {
      const outcome = await this.attempt(payment, candidate, mandateReference);
      if (outcome === 'done') return;
    }
    await this.prisma.$transaction((tx) =>
      this.transitions.apply(tx, payment, 'failed', {
        failureCode: 'processor_unavailable',
        failureMessage: 'No payment processor could accept this payment. Try again later.',
      }),
    );
  }

  private async attempt(payment: Payment, candidate: Pick<Candidate, 'vendorId'>, mandateReference: string | null): Promise<'done' | 'next'> {
    const vendor = await this.prisma.vendor.findUniqueOrThrow({ where: { id: candidate.vendorId }, select: { id: true, adapter: true } });
    const [cred, fee] = await Promise.all([
      this.secrets.credentialFor(vendor.id, payment.mode),
      this.prisma.vendorFee.findUnique({ where: { vendorId_method_currency: { vendorId: vendor.id, method: payment.method, currency: payment.currency } } }),
    ]);
    // Both were checked by routing a moment ago; this covers a revoke in between.
    if (!cred || !fee) {
      await this.recordAttempt(payment.id, vendor.id, { kind: 'retryable_error', error: !cred ? 'No usable credential' : 'No fee schedule', httpStatus: null, latencyMs: null });
      return 'next';
    }

    const result = await this.adapters.get(vendor.adapter as VendorAdapterId).createPayment(cred.credential, {
      paymentId: payment.id,
      amount: Number(payment.amount),
      currency: payment.currency as Currency,
      method: payment.method as PaymentMethod,
      reference: payment.reference,
      description: payment.description,
      customerEmail: payment.customerEmail,
      mandateReference,
    });
    await this.recordAttempt(payment.id, vendor.id, result);

    if (result.kind === 'retryable_error') return 'next';
    if (result.kind === 'rejected') {
      await this.prisma.$transaction((tx) =>
        this.transitions.apply(tx, payment, 'failed', { vendorId: vendor.id, failureCode: 'processor_declined', failureMessage: result.error }),
      );
      return 'done';
    }

    // Accepted: pin the vendor and capture its fee now. The DB trigger keeps it immutable afterwards.
    const snapshot = computeVendorFee(payment.amount, payment.currency, { percent: fee.percent.toFixed(4), fixedMinor: fee.fixedMinor, currency: fee.currency });
    const applied = await this.prisma.$transaction((tx) =>
      this.transitions.apply(tx, payment, result.status, {
        vendorId: vendor.id,
        vendorCredentialId: cred.id,
        vendorReference: result.vendorReference,
        encryptedClientSecret: result.clientSecret ? this.box.seal(result.clientSecret, clientSecretContext(payment.id)) : null,
        ...snapshot,
      }),
    );
    if (!applied) this.logger.warn(`Payment ${payment.id} changed state while vendor ${vendor.id} was accepting it`);
    return 'done';
  }

  private async recordAttempt(paymentId: string, vendorId: string, r: VendorPaymentResult) {
    await this.prisma.paymentAttempt.create({
      data: {
        paymentId,
        vendorId,
        outcome: r.kind,
        httpStatus: r.httpStatus,
        latencyMs: r.latencyMs,
        error: r.kind === 'created' ? null : r.error,
        createdAt: this.clock.now(),
      },
    });
  }
}

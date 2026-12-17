import { Injectable } from '@nestjs/common';
import type { Payment } from '@payvo/db';
import { CHECKOUT_METHODS, type CheckoutAction, type CheckoutMethod, type SimulateOutcome, type VendorAdapterId } from '@payvo/schemas';
import { Clock } from '../common/clock.js';
import { apiError } from '../common/errors.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SecretBox } from '../secrets/secret-box.service.js';
import { AdapterRegistry } from '../vendors/adapters/adapter-registry.js';
import { VendorSecrets } from '../vendors/vendor-secrets.service.js';
import { clientSecretContext } from './payment-processor.js';
import { PaymentTransitions } from './payment-transitions.js';

/** Minimum time between vendor status calls for one payment, however often it is asked. */
const SYNC_INTERVAL_MS = 5_000;

const SIMULATED_FAILURES: Record<NonNullable<SimulateOutcome['failureCode']>, string> = {
  card_declined: 'Your bank declined the transaction. Try a different card or payment method.',
  insufficient_funds: 'The account has insufficient funds.',
  upi_declined: 'The payment was declined in your UPI app.',
  bank_declined: 'Your bank declined the payment.',
};

/**
 * The customer's next step: `action` to take, `none` when the payment isn't waiting for them (or
 * the vendor just refused it, which fails it), `unavailable` when the vendor can't be reached.
 */
export type NextStep = { kind: 'action'; action: CheckoutAction } | { kind: 'none' } | { kind: 'unavailable' };

const isCheckoutMethod = (m: string): m is CheckoutMethod => (CHECKOUT_METHODS as readonly string[]).includes(m);

/**
 * What happens to a payment while its customer is present, shared by hosted checkout and the
 * direct payments API: the step the customer must take at the vendor, refreshing the status from
 * the vendor, and the test processor's simulated outcomes.
 */
@Injectable()
export class PaymentActions {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adapters: AdapterRegistry,
    private readonly secrets: VendorSecrets,
    private readonly transitions: PaymentTransitions,
    private readonly box: SecretBox,
    private readonly clock: Clock,
  ) {}

  /** `returnUrl`: where a bank or vendor page sends the customer back to. */
  async next(payment: Payment, returnUrl: string | null): Promise<NextStep> {
    if (payment.status !== 'pending' && payment.status !== 'processing') return { kind: 'none' };
    if (!isCheckoutMethod(payment.method) || !payment.vendorId || !payment.vendorCredentialId || !payment.vendorReference) return { kind: 'none' };
    const [vendor, cred] = await Promise.all([
      this.prisma.vendor.findUniqueOrThrow({ where: { id: payment.vendorId }, select: { adapter: true } }),
      this.secrets.credentialById(payment.vendorCredentialId),
    ]);
    if (!cred) return { kind: 'unavailable' };

    const result = await this.adapters.get(vendor.adapter as VendorAdapterId).checkoutAction(cred, {
      vendorReference: payment.vendorReference,
      clientSecret: payment.encryptedClientSecret ? this.box.open(payment.encryptedClientSecret, clientSecretContext(payment.id)) : null,
      method: payment.method,
      bank: payment.bank,
      returnUrl,
    });
    if (result.ok) return { kind: 'action', action: result.action };
    if (!result.rejected) return { kind: 'unavailable' };
    await this.prisma.$transaction((tx) => this.transitions.apply(tx, payment, 'failed', { failureCode: 'processor_declined', failureMessage: result.error }));
    return { kind: 'none' };
  }

  /** Refreshes the status from the vendor, at most every few seconds per payment. */
  async sync(payment: Payment): Promise<void> {
    const now = this.clock.now();
    const due = !payment.vendorSyncedAt || now.getTime() - payment.vendorSyncedAt.getTime() >= SYNC_INTERVAL_MS;
    if (!due || !payment.vendorId || !payment.vendorCredentialId || !payment.vendorReference) return;
    if (payment.status !== 'pending' && payment.status !== 'processing') return;

    await this.prisma.payment.update({ where: { id: payment.id }, data: { vendorSyncedAt: now } });
    const [vendor, cred] = await Promise.all([
      this.prisma.vendor.findUniqueOrThrow({ where: { id: payment.vendorId }, select: { adapter: true } }),
      this.secrets.credentialById(payment.vendorCredentialId),
    ]);
    const result = cred ? await this.adapters.get(vendor.adapter as VendorAdapterId).getStatus(cred, payment.vendorReference) : null;
    if (!result?.ok) return;
    await this.prisma.$transaction(async (tx) => {
      if (result.status && result.status !== payment.status) {
        const failure = result.status === 'failed' && result.failure ? { failureCode: result.failure.code, failureMessage: result.failure.message } : {};
        await this.transitions.apply(tx, payment, result.status, failure);
      } else if (result.failure && payment.status === 'pending') {
        await tx.payment.update({ where: { id: payment.id }, data: { failureCode: result.failure.code, failureMessage: result.failure.message } });
      }
    });
  }

  /** Test processor only: records what the simulated customer did. */
  async simulate(payment: Payment, body: SimulateOutcome): Promise<void> {
    const vendor = payment.vendorId ? await this.prisma.vendor.findUnique({ where: { id: payment.vendorId }, select: { adapter: true } }) : null;
    if (payment.mode !== 'test' || vendor?.adapter !== 'simulator') throw apiError(409, 'INVALID_STATE', 'Only test-processor payments can be simulated');
    if (payment.status !== 'pending') throw apiError(409, 'INVALID_STATE', 'This payment is no longer waiting for the customer');

    await this.prisma.$transaction(async (tx) => {
      if (body.outcome === 'succeed') await this.transitions.apply(tx, payment, 'succeeded');
      else {
        const code = body.failureCode ?? 'card_declined';
        await this.transitions.apply(tx, payment, 'failed', { failureCode: code, failureMessage: SIMULATED_FAILURES[code] });
      }
    });
  }
}

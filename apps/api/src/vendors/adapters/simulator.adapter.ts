import { Injectable } from '@nestjs/common';
import type {
  AdapterCredential,
  CheckoutActionResult,
  MandateActionResult,
  VendorAdapter,
  VendorMandateRequest,
  VendorMandateResult,
  VendorMandateStatusResult,
  VendorPaymentRequest,
  VendorPaymentResult,
  VendorRefundRequest,
  VendorRefundResult,
  VendorRefundStatusResult,
  VendorStatusResult,
} from './vendor-adapter.js';

const instant = { httpStatus: null, latencyMs: 0 } as const;

/**
 * Payvo Test Processor. Accepts every payment without network calls; the hosted checkout page
 * then asks Payvo to simulate the outcome (CheckoutService.simulate). Test mode only: live
 * credentials are refused, so it can never be routed a live payment.
 *
 * Refunds succeed at once. Mandates wait for the hosted page's approve / decline buttons
 * (MandatesService.simulate); charges on an active mandate succeed at once.
 */
@Injectable()
export class SimulatorAdapter implements VendorAdapter {
  readonly id = 'simulator' as const;

  validateFormat({ type }: Pick<AdapterCredential, 'type'>): string | null {
    return type === 'live' ? 'The test processor only accepts test or sandbox credentials' : null;
  }

  checkCredentials() {
    return Promise.resolve({ ok: true, httpStatus: null, latencyMs: 0, error: null });
  }

  createPayment(_cred: AdapterCredential, p: VendorPaymentRequest): Promise<VendorPaymentResult> {
    return Promise.resolve({
      kind: 'created',
      vendorReference: `sim_${p.paymentId}`,
      clientSecret: null,
      // A mandate charge needs no customer: the debit simply goes through.
      status: p.mandateReference ? 'succeeded' : 'pending',
      ...instant,
    });
  }

  checkoutAction(): Promise<CheckoutActionResult> {
    return Promise.resolve({ ok: true, action: { type: 'simulator' } });
  }

  /** The simulated state lives in Payvo; there is nothing to fetch. */
  getStatus(): Promise<VendorStatusResult> {
    return Promise.resolve({ ok: true, status: null, failure: null });
  }

  refund(_cred: AdapterCredential, r: VendorRefundRequest): Promise<VendorRefundResult> {
    return Promise.resolve({ kind: 'created', vendorReference: `sim_${r.refundId}`, status: 'succeeded', ...instant });
  }

  getRefundStatus(): Promise<VendorRefundStatusResult> {
    return Promise.resolve({ ok: true, status: null, failure: null });
  }

  createMandate(_cred: AdapterCredential, m: VendorMandateRequest): Promise<VendorMandateResult> {
    return Promise.resolve({ kind: 'created', vendorReference: `sim_${m.mandateId}`, ...instant });
  }

  mandateAction(): Promise<MandateActionResult> {
    return Promise.resolve({ ok: true, action: { type: 'simulator' } });
  }

  getMandateStatus(): Promise<VendorMandateStatusResult> {
    return Promise.resolve({ ok: true, status: null, failure: null });
  }

  cancelMandate() {
    return Promise.resolve({ ok: true, error: null });
  }

  verifyWebhookSignature() {
    return false;
  }

  parseWebhook() {
    return null;
  }
}

import { Injectable } from '@nestjs/common';
import type { AdapterCredential, CheckoutActionResult, VendorAdapter, VendorPaymentRequest, VendorPaymentResult, VendorStatusResult } from './vendor-adapter.js';

/**
 * Payvo Test Processor. Accepts every payment without network calls; the hosted checkout page
 * then asks Payvo to simulate the outcome (CheckoutService.simulate). Test mode only: live
 * credentials are refused, so it can never be routed a live payment.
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
    return Promise.resolve({ kind: 'created', vendorReference: `sim_${p.paymentId}`, clientSecret: null, status: 'pending', httpStatus: null, latencyMs: 0 });
  }

  checkoutAction(): Promise<CheckoutActionResult> {
    return Promise.resolve({ ok: true, action: { type: 'simulator' } });
  }

  /** The simulated state lives in Payvo; there is nothing to fetch. */
  getStatus(): Promise<VendorStatusResult> {
    return Promise.resolve({ ok: true, status: null, failure: null });
  }

  verifyWebhookSignature() {
    return false;
  }

  parseWebhook() {
    return null;
  }
}

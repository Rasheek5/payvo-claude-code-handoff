import { Injectable } from '@nestjs/common';
import type { PayoutAdapter, PayoutCredentials, PayoutSendResult, PayoutStatusResult, PayoutTransfer } from './payout-adapter.js';

const OK = 'simpo_ok_';
const FAIL = 'simpo_fail_';

/**
 * "Payvo Test Payouts": test mode only, no money moves. The transfer is accepted at once and
 * reported paid on the next status check; an account number ending in 0000 bounces, so Finance
 * can rehearse a failed transfer. The outcome is encoded in the reference, so it needs no state.
 */
@Injectable()
export class SimulatorPayoutAdapter implements PayoutAdapter {
  readonly id = 'simulator' as const;

  validateCredentials(_c: PayoutCredentials, mode: string) {
    return mode === 'test' ? null : 'Payvo Test Payouts only pays test settlements';
  }

  send(_c: PayoutCredentials, t: PayoutTransfer): Promise<PayoutSendResult> {
    const bounces = t.bank.accountNumber.replace(/\D/g, '').endsWith('0000');
    return Promise.resolve({ kind: 'sent', reference: `${bounces ? FAIL : OK}${t.idempotencyKey}`, state: 'processing', bankReference: null, failureReason: null });
  }

  getStatus(_c: PayoutCredentials, reference: string): Promise<PayoutStatusResult> {
    if (reference.startsWith(FAIL)) return Promise.resolve({ ok: true, state: 'failed', bankReference: null, failureReason: 'Account closed (test payout)' });
    return Promise.resolve({ ok: true, state: 'paid', bankReference: reference.toUpperCase(), failureReason: null });
  }

  verifyWebhookSignature() {
    return false;
  }

  parseWebhook() {
    return null;
  }
}

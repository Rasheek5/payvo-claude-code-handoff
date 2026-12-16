import { Injectable } from '@nestjs/common';
import { hmacSha256Hex, safeEqualHex } from '../../common/hmac.js';
import { callJson, describeStatus, parseJson, str, timedCall } from '../../vendors/adapters/check.js';
import { VendorHttp } from '../../vendors/adapters/vendor-http.js';
import type {
  PayoutAdapter,
  PayoutCredentials,
  PayoutSendResult,
  PayoutState,
  PayoutStatus,
  PayoutStatusResult,
  PayoutTransfer,
} from './payout-adapter.js';

const BASE = 'https://api.razorpay.com';
/** IMPS is instant up to INR 5,00,000 (in paise); larger transfers go by NEFT. */
const IMPS_LIMIT = 5_00_000_00;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const REFERENCE_MAX = 40;
const NARRATION_MAX = 30;
const ERROR_MAX = 200;

/** RazorpayX payout statuses. Reversed = the bank returned a processed transfer. */
const STATE: Record<string, PayoutState> = {
  queued: 'processing',
  pending: 'processing',
  scheduled: 'processing',
  processing: 'processing',
  processed: 'paid',
  reversed: 'failed',
  cancelled: 'failed',
  rejected: 'failed',
  failed: 'failed',
};

/**
 * RazorpayX Payouts (INR only): one composite call creates the contact, fund account and payout.
 * Credentials: keyId + keySecret (basic auth) and the RazorpayX account number money leaves from.
 * The merchant's IFSC is the bank account's branch code.
 */
@Injectable()
export class RazorpayXPayoutAdapter implements PayoutAdapter {
  readonly id = 'razorpayx' as const;

  constructor(private readonly http: VendorHttp) {}

  validateCredentials(c: PayoutCredentials, mode: string) {
    const prefix = mode === 'live' ? 'rzp_live_' : 'rzp_test_';
    if (!c.keyId?.startsWith(prefix)) return `The key ID should start with ${prefix}`;
    if (!c.keySecret) return 'Add the key secret';
    if (!/^\d{8,20}$/.test(c.accountNumber ?? '')) return 'The RazorpayX account number is 8 to 20 digits';
    return null;
  }

  async send(c: PayoutCredentials, t: PayoutTransfer): Promise<PayoutSendResult> {
    if (t.currency !== 'INR') return { kind: 'rejected', error: 'RazorpayX only pays out INR' };
    const ifsc = t.bank.branchCode?.trim().toUpperCase() ?? '';
    if (!IFSC.test(ifsc)) return { kind: 'rejected', error: 'The merchant’s bank account has no valid IFSC (branch code)' };

    const r = await timedCall(() =>
      this.http.request({
        method: 'POST',
        url: `${BASE}/v1/payouts`,
        headers: { authorization: auth(c), 'content-type': 'application/json', 'x-payout-idempotency': t.idempotencyKey },
        body: JSON.stringify({
          account_number: c.accountNumber,
          amount: t.amount,
          currency: 'INR',
          mode: t.amount <= IMPS_LIMIT ? 'IMPS' : 'NEFT',
          purpose: 'payout',
          queue_if_low_balance: true,
          reference_id: t.settlementId.slice(0, REFERENCE_MAX),
          narration: t.narration.replace(/[^A-Za-z0-9 ]/g, '').slice(0, NARRATION_MAX),
          fund_account: {
            account_type: 'bank_account',
            bank_account: { name: t.bank.holderName, ifsc, account_number: t.bank.accountNumber.replace(/[\s-]/g, '') },
            contact: { name: t.bank.holderName, type: 'vendor', reference_id: t.settlementId.slice(0, REFERENCE_MAX) },
          },
          notes: { payvo_settlement_id: t.settlementId },
        }),
      }),
    );
    if (r.kind === 'network') return { kind: 'unknown', error: r.error };
    const { status } = r.res;
    const json = parseJson(r.res.body);
    if (status >= 500) return { kind: 'unknown', error: describeStatus(status) };
    if (status === 401 || status === 403 || status === 429) return { kind: 'not_sent', error: describeStatus(status) };
    if (status < 200 || status >= 300) return { kind: 'rejected', error: (str(json, 'error', 'description') ?? describeStatus(status)).slice(0, ERROR_MAX) };
    const id = str(json, 'id');
    if (!id) return { kind: 'unknown', error: 'Unexpected response from RazorpayX' };
    return { kind: 'sent', reference: id, ...toStatus(json) };
  }

  async getStatus(c: PayoutCredentials, reference: string): Promise<PayoutStatusResult> {
    const r = await callJson(() => this.http.request({ method: 'GET', url: `${BASE}/v1/payouts/${encodeURIComponent(reference)}`, headers: { authorization: auth(c) } }));
    return r.ok ? { ok: true, ...toStatus(r.json) } : { ok: false, error: r.error };
  }

  /** `X-Razorpay-Signature: <hex hmac of the raw body>`, as for Razorpay payments. */
  verifyWebhookSignature(rawBody: string, headers: Record<string, string | undefined>, secret: string) {
    const signature = headers['x-razorpay-signature'];
    return !!signature && safeEqualHex(signature, hmacSha256Hex(secret, rawBody));
  }

  parseWebhook(rawBody: string) {
    const event = parseJson(rawBody);
    if (!str(event, 'event')?.startsWith('payout.')) return null;
    const payout = (event as { payload?: { payout?: { entity?: unknown } } }).payload?.payout?.entity;
    const reference = str(payout, 'id');
    return reference ? { reference, status: toStatus(payout) } : null;
  }
}

const auth = (c: PayoutCredentials) => `Basic ${Buffer.from(`${c.keyId}:${c.keySecret}`).toString('base64')}`;

function toStatus(payout: unknown): PayoutStatus {
  const state = STATE[str(payout, 'status') ?? ''] ?? 'processing';
  return {
    state,
    bankReference: state === 'paid' ? (str(payout, 'utr') ?? null) : null,
    failureReason: state === 'failed' ? (str(payout, 'status_details', 'description') ?? `Payout ${str(payout, 'status')}`).slice(0, ERROR_MAX) : null,
  };
}

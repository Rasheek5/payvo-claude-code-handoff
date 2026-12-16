import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { VendorHttp, type VendorHttpRequest, type VendorHttpResponse } from '../../vendors/adapters/vendor-http.js';
import type { PayoutTransfer } from './payout-adapter.js';
import { RazorpayXPayoutAdapter } from './razorpayx.payout-adapter.js';
import { SimulatorPayoutAdapter } from './simulator.payout-adapter.js';

class StubHttp extends VendorHttp {
  readonly requests: VendorHttpRequest[] = [];
  constructor(private readonly reply: (req: VendorHttpRequest) => VendorHttpResponse) {
    super();
  }
  request(req: VendorHttpRequest) {
    this.requests.push(req);
    return Promise.resolve(this.reply(req));
  }
}
const json = (body: object, status = 200) => () => ({ status, body: JSON.stringify(body) });

const creds = { keyId: 'rzp_test_x', keySecret: 'shh', accountNumber: '2323230000123456' };
const transfer: PayoutTransfer = {
  settlementId: 'stl_1',
  idempotencyKey: 'stl_1.1766000000000',
  amount: 1_250_00,
  currency: 'INR',
  bank: { id: 'acct_in', holderName: 'Asha Traders', bankName: 'HDFC Bank', currency: 'INR', accountNumber: '5010-0012-3456', swift: 'HDFCINBB', branchCode: 'hdfc0001234', primary: true },
  narration: 'Payvo payout 2026-12-14',
};

describe('RazorpayXPayoutAdapter', () => {
  it('checks credential formats per mode', () => {
    const a = new RazorpayXPayoutAdapter(new StubHttp(json({})));
    expect(a.validateCredentials(creds, 'test')).toBeNull();
    expect(a.validateCredentials(creds, 'live')).toMatch(/rzp_live_/);
    expect(a.validateCredentials({ ...creds, accountNumber: 'abc' }, 'test')).toMatch(/account number/);
  });

  it('sends one composite payout with an idempotency key, IMPS up to 5 lakh, NEFT above', async () => {
    const http = new StubHttp(json({ id: 'pout_1', status: 'processing' }));
    const a = new RazorpayXPayoutAdapter(http);
    expect(await a.send(creds, transfer)).toEqual({ kind: 'sent', reference: 'pout_1', state: 'processing', bankReference: null, failureReason: null });
    const req = http.requests[0]!;
    expect(req.headers['x-payout-idempotency']).toBe('stl_1.1766000000000');
    expect(JSON.parse(req.body!)).toMatchObject({
      account_number: '2323230000123456',
      amount: 1_250_00,
      mode: 'IMPS',
      narration: 'Payvo payout 20261214',
      fund_account: { account_type: 'bank_account', bank_account: { name: 'Asha Traders', ifsc: 'HDFC0001234', account_number: '501000123456' } },
    });
    await a.send(creds, { ...transfer, amount: 5_00_000_01 });
    expect(JSON.parse(http.requests[1]!.body!)).toMatchObject({ mode: 'NEFT' });
  });

  it('classifies failures: refused calls can be retried elsewhere, unanswered ones must not be', async () => {
    const send = (status: number) => new RazorpayXPayoutAdapter(new StubHttp(json({ error: { description: 'Invalid IFSC' } }, status))).send(creds, transfer);
    expect(await send(401)).toMatchObject({ kind: 'not_sent' });
    expect(await send(503)).toMatchObject({ kind: 'unknown' });
    expect(await send(400)).toEqual({ kind: 'rejected', error: 'Invalid IFSC' });
    const offline = new RazorpayXPayoutAdapter(new StubHttp(() => { throw new Error('ECONNRESET'); }));
    expect(await offline.send(creds, transfer)).toMatchObject({ kind: 'unknown' });

    const http = new StubHttp(json({}));
    expect(await new RazorpayXPayoutAdapter(http).send(creds, { ...transfer, bank: { ...transfer.bank, branchCode: undefined } })).toMatchObject({ kind: 'rejected' });
    expect(await new RazorpayXPayoutAdapter(http).send(creds, { ...transfer, currency: 'SGD' })).toMatchObject({ kind: 'rejected' });
    expect(http.requests).toHaveLength(0);
  });

  it('maps payout statuses, including reversals, and reads signed webhooks', async () => {
    const status = (body: object) => new RazorpayXPayoutAdapter(new StubHttp(json(body))).getStatus(creds, 'pout_1');
    expect(await status({ status: 'processed', utr: 'UTR123' })).toEqual({ ok: true, state: 'paid', bankReference: 'UTR123', failureReason: null });
    expect(await status({ status: 'queued' })).toMatchObject({ ok: true, state: 'processing' });
    expect(await status({ status: 'reversed', status_details: { description: 'Beneficiary account closed' } })).toMatchObject({ state: 'failed', failureReason: 'Beneficiary account closed' });

    const a = new RazorpayXPayoutAdapter(new StubHttp(json({})));
    const body = JSON.stringify({ event: 'payout.failed', payload: { payout: { entity: { id: 'pout_1', status: 'failed' } } } });
    const signature = createHmac('sha256', 'whsec').update(body).digest('hex');
    expect(a.verifyWebhookSignature(body, { 'x-razorpay-signature': signature }, 'whsec')).toBe(true);
    expect(a.verifyWebhookSignature(body, { 'x-razorpay-signature': signature }, 'other')).toBe(false);
    expect(a.parseWebhook(body)).toEqual({ reference: 'pout_1', status: { state: 'failed', bankReference: null, failureReason: 'Payout failed' } });
    expect(a.parseWebhook(JSON.stringify({ event: 'payment.captured' }))).toBeNull();
  });
});

describe('SimulatorPayoutAdapter', () => {
  it('pays on the next check, bounces accounts ending in 0000, and is test-only', async () => {
    const a = new SimulatorPayoutAdapter();
    expect(a.validateCredentials({}, 'live')).not.toBeNull();
    const ok = await a.send({}, transfer);
    expect(ok).toMatchObject({ kind: 'sent', state: 'processing' });
    expect(await a.getStatus({}, (ok as { reference: string }).reference)).toMatchObject({ state: 'paid' });
    const bounced = await a.send({}, { ...transfer, bank: { ...transfer.bank, accountNumber: '1230000' } });
    expect(await a.getStatus({}, (bounced as { reference: string }).reference)).toMatchObject({ state: 'failed' });
  });
});

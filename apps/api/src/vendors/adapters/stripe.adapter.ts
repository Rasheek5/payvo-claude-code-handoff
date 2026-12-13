import { Injectable } from '@nestjs/common';
import { VENDOR_ADAPTER_INFO } from '@payvo/schemas';
import { timedCheck } from './check.js';
import { hmacSha256Hex, safeEqualHex } from './hmac.js';
import type { AdapterCredential, VendorAdapter, WebhookSignatureInput } from './vendor-adapter.js';
import { VendorHttp } from './vendor-http.js';

/** Stripe signs webhooks with a timestamp; reject events older than this (Stripe's default tolerance). */
const WEBHOOK_TOLERANCE_SECONDS = 300;

@Injectable()
export class StripeAdapter implements VendorAdapter {
  readonly id = 'stripe' as const;
  private readonly base = VENDOR_ADAPTER_INFO.stripe.baseUrl;

  constructor(private readonly http: VendorHttp) {}

  validateFormat({ type, keyId, secret }: Pick<AdapterCredential, 'type' | 'keyId' | 'secret'>): string | null {
    const mode = type === 'live' ? 'live' : 'test';
    if (!keyId.startsWith(`pk_${mode}_`)) return `Publishable key should start with pk_${mode}_ for a ${type} credential`;
    if (!new RegExp(`^(sk|rk)_${mode}_`).test(secret)) {
      return `Secret key should start with sk_${mode}_ or rk_${mode}_ for a ${type} credential`;
    }
    return null;
  }

  checkCredentials(cred: AdapterCredential) {
    // The balance endpoint is read-only and available to every account.
    return timedCheck(() => this.http.request({ method: 'GET', url: `${this.base}/v1/balance`, headers: { authorization: `Bearer ${cred.secret}` } }));
  }

  /** `Stripe-Signature: t=<unix>,v1=<hex hmac of "t.body">[,v1=…]`. */
  verifyWebhookSignature({ rawBody, headers, secret, now }: WebhookSignatureInput): boolean {
    const header = headers['stripe-signature'];
    if (!header) return false;
    const parts = header.split(',').map((p) => p.split('=') as [string, string | undefined]);
    const t = Number(parts.find(([k]) => k === 't')?.[1]);
    const signatures = parts.filter(([k, v]) => k === 'v1' && v).map(([, v]) => v!);
    if (!Number.isFinite(t) || !signatures.length) return false;
    if (Math.abs(now.getTime() / 1000 - t) > WEBHOOK_TOLERANCE_SECONDS) return false;
    const expected = hmacSha256Hex(secret, `${t}.${rawBody}`);
    return signatures.some((s) => safeEqualHex(s, expected));
  }
}

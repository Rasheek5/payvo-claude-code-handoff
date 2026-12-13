import { Injectable } from '@nestjs/common';
import { VENDOR_ADAPTER_INFO } from '@payvo/schemas';
import { timedCheck } from './check.js';
import { hmacSha256Hex, safeEqualHex } from './hmac.js';
import type { AdapterCredential, VendorAdapter, WebhookSignatureInput } from './vendor-adapter.js';
import { VendorHttp } from './vendor-http.js';

@Injectable()
export class RazorpayAdapter implements VendorAdapter {
  readonly id = 'razorpay' as const;
  private readonly base = VENDOR_ADAPTER_INFO.razorpay.baseUrl;

  constructor(private readonly http: VendorHttp) {}

  validateFormat({ type, keyId }: Pick<AdapterCredential, 'type' | 'keyId' | 'secret'>): string | null {
    const mode = type === 'live' ? 'live' : 'test';
    return keyId.startsWith(`rzp_${mode}_`) ? null : `Key ID should start with rzp_${mode}_ for a ${type} credential`;
  }

  checkCredentials(cred: AdapterCredential) {
    const basic = Buffer.from(`${cred.keyId}:${cred.secret}`).toString('base64');
    return timedCheck(() => this.http.request({ method: 'GET', url: `${this.base}/v1/payments?count=1`, headers: { authorization: `Basic ${basic}` } }));
  }

  /** `X-Razorpay-Signature: <hex hmac of the raw body>`. */
  verifyWebhookSignature({ rawBody, headers, secret }: WebhookSignatureInput): boolean {
    const signature = headers['x-razorpay-signature'];
    return !!signature && safeEqualHex(signature, hmacSha256Hex(secret, rawBody));
  }
}

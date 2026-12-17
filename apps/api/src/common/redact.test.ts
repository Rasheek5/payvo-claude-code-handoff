import { describe, expect, it } from 'vitest';
import { redact } from './redact.js';

describe('redact', () => {
  it.each([
    ['merchant key pvsk_live_AbC123xyz987QWE leaked', 'merchant key pvsk_live_[redacted] leaked'],
    ['stripe sk_test_51Habcdefgh rejected', 'stripe sk_test_[redacted] rejected'],
    ['whsec_9f8e7d6c5b', 'whsec_[redacted]'],
    ['razorpay rzp_live_ABCdef123', 'razorpay rzp_live_[redacted]'],
    ['authorization: Bearer eyJhbGciOi.abc.def', 'authorization: Bearer [redacted]'],
    ['cookie payvo_admin_sid=Zx81kq0; path=/', 'cookie payvo_admin_sid=[redacted]; path=/'],
    ['{"password":"Correct-Horse9!","email":"x"}', '{"password":"[redacted]","email":"x"}'],
    ['client_secret=pi_123_secret_456&x=1', 'client_secret=[redacted]&x=1'],
    ['Bounce for ada.lovelace+shop@example.com', 'Bounce for [email]@example.com'],
    ['card 4242 4242 4242 4242 declined', 'card [number …4242] declined'],
    ['account 0012345678901 invalid', 'account [number …8901] invalid'],
    ['stored k1.AAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBB.CCCC', 'stored [ciphertext]'],
  ])('%s', (input, output) => expect(redact(input)).toBe(output));

  it('leaves ids, amounts, dates and short numbers alone', () => {
    const line = 'Payment pay_3TkbzQ1t8 for 45.90 SGD at 2026-12-17T09:00:00Z failed after 3 attempts (HTTP 502)';
    expect(redact(line)).toBe(line);
  });
});

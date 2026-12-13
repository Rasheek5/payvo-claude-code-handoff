import { hmacSha256Hex } from '../common/hmac.js';

export const SIGNATURE_HEADER = 'payvo-signature';

/**
 * `Payvo-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`. Merchants
 * recompute it with their endpoint secret and reject old timestamps to stop replays.
 */
export function signPayload(secret: string, body: string, at: Date): string {
  const t = Math.floor(at.getTime() / 1000);
  return `t=${t},v1=${hmacSha256Hex(secret, `${t}.${body}`)}`;
}

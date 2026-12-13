import { isIP } from 'node:net';

/** Hostnames that must never receive webhooks in production (SSRF into our own network). */
const BLOCKED_HOSTS = new Set(['localhost', 'metadata.google.internal']);

function isPrivateIp(host: string): boolean {
  const ip = host.replace(/^\[|\]$/g, '');
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number) as [number, number];
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  if (isIP(ip) === 6) return ip === '::1' || ip === '::' || /^f[cd]/i.test(ip) || /^fe80/i.test(ip) || /^::ffff:/i.test(ip);
  return false;
}

/**
 * Why a webhook URL is not allowed, or null. In production endpoints must be public HTTPS.
 * Hostnames that resolve to private addresses need a DNS-level check at send time; that lands
 * with the egress proxy (docs/api/phase-4-payments.md).
 */
export function endpointUrlProblem(raw: string, production: boolean): string | null {
  const url = new URL(raw);
  if (url.username || url.password) return 'URL must not contain credentials';
  if (!production) return null;
  if (url.protocol !== 'https:') return 'Use an https:// URL';
  const host = url.hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(host) || host.endsWith('.local') || host.endsWith('.internal') || isPrivateIp(host)) {
    return 'URL must point to a public host';
  }
  return null;
}

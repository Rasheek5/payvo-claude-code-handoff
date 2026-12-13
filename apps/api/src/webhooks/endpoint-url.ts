import { isIP } from 'node:net';
import { isPublicIp } from '../common/public-network.js';

/** Hostnames that must never receive webhooks in production (SSRF into our own network). */
const BLOCKED_HOSTS = new Set(['localhost', 'metadata.google.internal']);

const isPrivateIp = (host: string) => isIP(host.replace(/^\[|\]$/g, '')) !== 0 && !isPublicIp(host);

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

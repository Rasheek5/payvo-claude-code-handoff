import { lookup, type LookupAddress } from 'node:dns';
import { isIP } from 'node:net';
import { Agent } from 'undici';

/** IPv4 ranges that are not the public internet (RFC 6890 and friends). [base, prefix length] */
const NON_PUBLIC_V4: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];
const v4 = (ip: string) => ip.split('.').reduce((n, part) => (n << 8) + Number(part), 0) >>> 0;
const inRange = (ip: number, [base, bits]: [string, number]) => bits === 0 || ip >>> (32 - bits) === v4(base) >>> (32 - bits);

/** True for addresses on the public internet; false for private, loopback, link-local, metadata, etc. */
export function isPublicIp(address: string): boolean {
  const ip = address.replace(/^\[|\]$/g, '');
  if (isIP(ip) === 4) return !NON_PUBLIC_V4.some((r) => inRange(v4(ip), r));
  if (isIP(ip) !== 6) return false;
  const lower = ip.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped) return isPublicIp(mapped[1]!);
  if (lower === '::' || lower === '::1') return false;
  // Unique local fc00::/7, link-local fe80::/10, multicast ff00::/8, documentation 2001:db8::/32, NAT64 64:ff9b::/96.
  return !/^(f[cd]|fe[89ab]|ff|2001:0?db8:|64:ff9b:)/.test(lower);
}

class BlockedAddressError extends Error {
  readonly code = 'EBLOCKEDADDRESS';
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/**
 * DNS lookup that refuses non-public addresses. Runs when the socket connects, so a hostname that
 * re-resolves to an internal address between check and use (DNS rebinding) is still refused.
 */
function publicOnlyLookup(hostname: string, options: { all?: boolean }, callback: LookupCallback) {
  lookup(hostname, { all: true }, (err, addresses) => {
    if (err) return callback(err, '');
    if (!addresses.length || addresses.some((a) => !isPublicIp(a.address))) {
      return callback(new BlockedAddressError(`${hostname} does not resolve to a public address`), '');
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0]!.address, addresses[0]!.family);
  });
}

/** undici dispatcher for requests to merchant-supplied URLs (SSRF protection). */
export function publicOnlyAgent(): Agent {
  return new Agent({ connect: { lookup: publicOnlyLookup as never, timeout: 5_000 }, headersTimeout: 10_000, bodyTimeout: 10_000 });
}

/** Why a URL may not be fetched from our servers, or null. IP literals skip DNS, so check them here. */
export function publicUrlProblem(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return 'Invalid URL';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'Only http(s) URLs are allowed';
  if (url.username || url.password) return 'URL must not contain credentials';
  if (url.port && url.port !== '80' && url.port !== '443') return 'Only the standard ports (80, 443) are allowed';
  const host = url.hostname.toLowerCase();
  if (isIP(host.replace(/^\[|\]$/g, '')) && !isPublicIp(host)) return 'URL must point to a public host';
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return 'URL must point to a public host';
  return null;
}

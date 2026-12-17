import { NextResponse, type NextRequest } from 'next/server';

/**
 * Security headers for every page of the Next.js apps (docs/SECURITY.md, frontend). Each app's
 * proxy.ts calls `secureResponse` with what it must allow beyond its own origin: the hosted
 * checkout names its card vendors; admin and merchant allow nothing else.
 *
 * Scripts: a fresh nonce per request plus 'strict-dynamic'. Next.js reads the CSP from the request
 * and puts the nonce on its own scripts; a nonce'd script may load vendor SDKs, nothing else runs.
 * Styles: 'unsafe-inline' (React style attributes), which can't run code.
 */
export interface SecurityPolicy {
  /** Extra hosts per directive, e.g. { 'frame-src': ['https://js.stripe.com'] }. */
  allow?: Partial<Record<'script-src' | 'connect-src' | 'frame-src' | 'img-src', string[]>>;
  /** Referrer-Policy. Checkout uses 'no-referrer': its URLs carry session ids. */
  referrer?: 'no-referrer' | 'strict-origin-when-cross-origin';
  /**
   * Cross-Origin-Opener-Policy. 'same-origin' everywhere except where a page must keep its
   * link to the window that opened it: the hosted checkout in the web SDK's popup.
   */
  opener?: 'same-origin' | 'unsafe-none';
}

/** Behind a TLS-terminating load balancer the app sees http; trust its forwarded protocol. */
const isHttps = (req: NextRequest) => req.nextUrl.protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';

export function contentSecurityPolicy(nonce: string, policy: SecurityPolicy, opts: { dev: boolean; https: boolean }): string {
  const allow = policy.allow ?? {};
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(opts.dev ? ["'unsafe-eval'"] : []), ...(allow['script-src'] ?? [])],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', ...(allow['img-src'] ?? [])],
    'font-src': ["'self'"],
    'connect-src': ["'self'", ...(opts.dev ? ['ws:'] : []), ...(allow['connect-src'] ?? [])],
    'frame-src': allow['frame-src']?.length ? allow['frame-src'] : ["'none'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  const csp = Object.entries(directives).map(([k, v]) => `${k} ${v.join(' ')}`);
  if (opts.https) csp.push('upgrade-insecure-requests');
  return csp.join('; ');
}

export function secureResponse(request: NextRequest, policy: SecurityPolicy = {}): NextResponse {
  const nonce = btoa(crypto.randomUUID());
  const https = isHttps(request);
  const csp = contentSecurityPolicy(nonce, policy, { dev: process.env.NODE_ENV === 'development', https });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('content-security-policy', csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });

  const h = response.headers;
  h.set('content-security-policy', csp);
  h.set('x-frame-options', 'DENY');
  h.set('x-content-type-options', 'nosniff');
  h.set('referrer-policy', policy.referrer ?? 'strict-origin-when-cross-origin');
  h.set('permissions-policy', 'camera=(), microphone=(), geolocation=(), usb=(), interest-cohort=()');
  h.set('cross-origin-opener-policy', policy.opener ?? 'same-origin');
  // Two years, subdomains, preload-ready. Only over HTTPS: browsers ignore it on http anyway.
  if (https) h.set('strict-transport-security', 'max-age=63072000; includeSubDomains; preload');
  return response;
}


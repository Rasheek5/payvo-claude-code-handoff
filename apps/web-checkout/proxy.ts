import type { NextRequest } from 'next/server';
import { secureResponse } from '@payvo/ui/security';

/** Pages a web SDK popup shows: checkout itself and its loading page. */
const SDK_PAGES = /^\/(c\/|sdk\/start$)/;

/**
 * Security headers and a per-request CSP nonce on every page (docs/SECURITY.md). The hosted
 * checkout may load only its card vendors' SDKs (Stripe Elements, Razorpay Checkout), whose card
 * fields are their own iframes: card numbers never touch Payvo (PCI SAQ-A).
 */
export function proxy(request: NextRequest) {
  return secureResponse(request, {
    referrer: 'no-referrer',
    // The web SDK opens checkout in a popup that signals its opener when the customer is done
    // (lib/sdk.ts). Only checkout pages relax this; they still can't be framed (frame-ancestors).
    opener: SDK_PAGES.test(request.nextUrl.pathname) ? 'unsafe-none' : 'same-origin',
    allow: {
      'script-src': ['https://js.stripe.com', 'https://*.js.stripe.com', 'https://checkout.razorpay.com'],
      'connect-src': ['https://api.stripe.com', 'https://api.razorpay.com', 'https://lumberjack.razorpay.com'],
      'frame-src': ['https://js.stripe.com', 'https://*.js.stripe.com', 'https://hooks.stripe.com', 'https://api.razorpay.com'],
      'img-src': ['https://*.stripe.com', 'https://cdn.razorpay.com'],
    },
  });
}

// Literal: Next reads the matcher statically.
export const config = { matcher: ['/((?!api/|_next/static|_next/image|favicon.ico|robots.txt).*)'] };

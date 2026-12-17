import type { NextRequest } from 'next/server';
import { secureResponse } from '@payvo/ui/security';

/**
 * Security headers and a per-request CSP nonce on every page (docs/SECURITY.md). The hosted
 * checkout may load only its card vendors' SDKs (Stripe Elements, Razorpay Checkout), whose card
 * fields are their own iframes: card numbers never touch Payvo (PCI SAQ-A).
 */
export function proxy(request: NextRequest) {
  return secureResponse(request, {
    referrer: 'no-referrer',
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

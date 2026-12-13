import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@payvo/ui'],
  poweredByHeader: false,
  // /api/* is proxied to the Payvo API by app/api/[...path]/route.ts (API_URL read at runtime).
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // Never framed: a framed payment page invites clickjacking.
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Session ids are in the URL: never leak them to vendor or bank pages.
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
    ];
  },
};

export default config;

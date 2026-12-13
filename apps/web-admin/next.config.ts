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
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
    ];
  },
};

export default config;

import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@payvo/ui'],
  poweredByHeader: false,
  // Security headers and the CSP nonce are set per request in proxy.ts (docs/SECURITY.md).
  // /api/* is proxied to the Payvo API by app/api/[...path]/route.ts (API_URL read at runtime).
};

export default config;

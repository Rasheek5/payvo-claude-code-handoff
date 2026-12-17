import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@payvo/ui'],
  // Docker images (NEXT_OUTPUT=standalone) ship only the traced server files, from the repo root.
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  poweredByHeader: false,
  // Security headers and the CSP nonce are set per request in proxy.ts (docs/SECURITY.md).
};

export default config;

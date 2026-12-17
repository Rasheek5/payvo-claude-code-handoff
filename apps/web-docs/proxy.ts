import type { NextRequest } from 'next/server';
import { secureResponse } from '@payvo/ui/security';

/** Security headers and a per-request CSP nonce on every page (docs/SECURITY.md). Public, no sessions. */
export function proxy(request: NextRequest) {
  return secureResponse(request);
}

// Literal: Next reads the matcher statically.
export const config = { matcher: ['/((?!api/|_next/static|_next/image|favicon.ico|robots.txt|openapi.json).*)'] };

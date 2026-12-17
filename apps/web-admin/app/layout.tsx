import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { QueryProvider } from '@payvo/ui/query';
import { inter, mono } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Payvo Admin', template: '%s · Payvo Admin' },
  robots: { index: false, follow: false },
};

/**
 * Every page renders per request, the 404 included: the CSP nonce in proxy.ts is new each time
 * and must be on every script Next.js emits (docs/SECURITY.md).
 */
export const dynamic = 'force-dynamic';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable}`}>
      <body>
        <QueryProvider>{children}</QueryProvider>
      </body>
    </html>
  );
}

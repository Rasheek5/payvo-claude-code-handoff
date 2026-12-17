import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { Sidebar } from '@/components/Sidebar';
import { DASHBOARD_URL } from '@/lib/site';
import { inter, mono } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Payvo Docs', template: '%s · Payvo Docs' },
  description: 'Accept local payments across Southeast Asia and India with one API.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

/**
 * Every page renders per request: the CSP nonce in proxy.ts is new each time and must be on
 * every script Next.js emits (docs/SECURITY.md). Highlighted code is cached in memory.
 */
export const dynamic = 'force-dynamic';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable}`}>
      <body>
        <header className="d-top">
          <Link href="/" className="d-brand">
            <span className="d-mark" aria-hidden>
              P
            </span>
            Payvo <small>Docs</small>
          </Link>
          <nav className="d-top-links" aria-label="Elsewhere">
            <Link href="/reference/payments">API reference</Link>
            <a href="/openapi.json">OpenAPI</a>
            <a className="btn" href={DASHBOARD_URL}>
              Dashboard
            </a>
          </nav>
        </header>
        <div className="d-shell">
          <Sidebar />
          <main className="d-main" id="content">
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}

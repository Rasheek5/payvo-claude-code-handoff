import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { inter, mono } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Checkout', template: '%s · Payvo Checkout' },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable}`}>
      <body className="co-page">{children}</body>
    </html>
  );
}

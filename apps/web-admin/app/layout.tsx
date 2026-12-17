import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { QueryProvider } from '@payvo/ui/query';
import { inter, mono } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Payvo Admin', template: '%s · Payvo Admin' },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable}`}>
      <body>
        <QueryProvider>{children}</QueryProvider>
      </body>
    </html>
  );
}

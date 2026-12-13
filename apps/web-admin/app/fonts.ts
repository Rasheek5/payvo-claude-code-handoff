import { Inter, JetBrains_Mono } from 'next/font/google';

// Self-hosted at build time by next/font. Exposed as CSS variables used by globals.css.
export const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
});
export const mono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-jbm',
  display: 'swap',
});

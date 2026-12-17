import type { Metadata } from 'next';
import { Notice } from '@/components/Notice';

export const metadata: Metadata = { title: 'Opening checkout', robots: { index: false, follow: false } };

/** The web SDK's popup shows this while the merchant's server creates the checkout session. */
export default function SdkStart() {
  return <Notice icon="🔒" title="Opening secure checkout…" text="This takes a moment. Keep this window open." />;
}

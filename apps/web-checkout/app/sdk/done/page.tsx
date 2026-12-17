import type { Metadata } from 'next';
import { Notice } from '@/components/Notice';

export const metadata: Metadata = { title: 'Done', robots: { index: false, follow: false } };

/** Native SDKs stop their web view on its way here; seen only if the page was opened elsewhere. */
export default function SdkDone() {
  return <Notice icon="✓" title="You're all set" text="Return to the app to continue." />;
}

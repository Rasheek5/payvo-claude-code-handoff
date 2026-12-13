import type { Metadata } from 'next';
import { SetupFlow } from '@payvo/ui/auth';
import { HOST } from '@/lib/session';

export const metadata: Metadata = { title: 'Set up your account', referrer: 'no-referrer' };

export default async function SetupPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <SetupFlow token={token} host={HOST} />;
}

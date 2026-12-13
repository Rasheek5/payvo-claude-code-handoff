import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { LoginFlow } from '@payvo/ui/auth';
import { getSession, HOST } from '@/lib/session';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage() {
  if (await getSession()) redirect('/');
  return <LoginFlow realm="merchant" host={HOST} />;
}

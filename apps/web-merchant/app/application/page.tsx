import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ApplicationStatus } from '@/components/onboarding/ApplicationStatus';
import { getOnboarding, getSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Application' };

/** Before approval: onboarding until the application is submitted, then its status. Approved merchants use the panel. */
export default async function ApplicationPage() {
  const [me, view] = await Promise.all([getSession(), getOnboarding()]);
  if (!me || !view) redirect('/login');
  if (view.editable) redirect('/onboarding');
  if (view.merchant.status === 'APPROVED') redirect('/');
  return <ApplicationStatus view={view} email={me.user.email} />;
}

import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { OnboardingWizard } from '@/components/onboarding/OnboardingWizard';
import { getOnboarding, getSession } from '@/lib/session';
import './onboarding.css';

export const metadata: Metadata = { title: 'Onboarding' };

export default async function OnboardingPage() {
  const [me, view] = await Promise.all([getSession(), getOnboarding()]);
  if (!me || !view) redirect('/login');
  if (!view.editable) redirect('/');
  return <OnboardingWizard initial={view} email={me.user.email} />;
}

import { redirect } from 'next/navigation';
import { ApplicationStatus } from '@/components/onboarding/ApplicationStatus';
import { getBilling, getOnboarding, getSession } from '@/lib/session';

/** Home: onboarding until the application is submitted, then its status (dashboard: Phase 9). */
export default async function Home() {
  const [me, view] = await Promise.all([getSession(), getOnboarding()]);
  if (!me || !view) redirect('/login');
  if (view.editable) redirect('/onboarding');
  const billing = view.merchant.status === 'APPROVED' ? await getBilling() : null;
  return <ApplicationStatus view={view} email={me.user.email} billing={billing} />;
}

import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import { SignOut } from './SignOut';

/** Placeholder until onboarding (Phase 6: port payvo-onboarding.html) and the merchant dashboard. */
export default async function Home() {
  const me = await getSession();
  if (!me) redirect('/login');
  return (
    <main className="setup-state">
      <div className="setup-state-card">
        <div className="suc-icon merchant" aria-hidden>✓</div>
        <h1 className="suc-title">Signed in as {me.user.fullName ?? me.user.email}</h1>
        <p className="suc-sub">
          <span className="mono">{me.user.email}</span>
          <br />
          Merchant onboarding arrives in Phase 6.
        </p>
        <SignOut />
      </div>
    </main>
  );
}

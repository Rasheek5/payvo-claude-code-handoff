import { redirect } from 'next/navigation';
import { ADMIN_ROLE_LABELS, type AdminRole } from '@payvo/schemas';
import { getSession } from '@/lib/session';
import { SignOut } from './SignOut';

/** Placeholder until the admin shell (Phase 2: port payvo-admin-v3.html). */
export default async function Home() {
  const me = await getSession();
  if (!me) redirect('/login');
  const role = me.user.role ? ADMIN_ROLE_LABELS[me.user.role as AdminRole] : '';
  return (
    <main className="setup-state">
      <div className="setup-state-card">
        <div className="suc-icon admin" aria-hidden>✓</div>
        <h1 className="suc-title">Signed in as {me.user.fullName ?? me.user.email}</h1>
        <p className="suc-sub">
          {role} · <span className="mono">{me.user.email}</span>
          <br />
          The admin panel arrives in Phase 2.
        </p>
        <SignOut />
      </div>
    </main>
  );
}

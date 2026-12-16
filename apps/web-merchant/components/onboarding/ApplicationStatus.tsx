import type { OnboardingView } from '@payvo/schemas';
import { SignOut } from '@/app/SignOut';

/**
 * Shown once the application is submitted, until Payvo decides (approved merchants use the
 * panel). Not in the prototype; uses the auth screens' state card.
 */
export function ApplicationStatus({ view, email }: { view: OnboardingView; email: string }) {
  return (
    <main className="setup-state">
      <div className="setup-state-card">
        <div className="suc-icon reset" aria-hidden>
          ⏱
        </div>
        <h1 className="suc-title">Application under review</h1>
        <p className="suc-sub">
          Our compliance team reviews applications within 1–2 business days. We will email <span className="mono">{email}</span> with the outcome.
          <br />
          Ref <span className="mono">{view.reference}</span>
          {view.submittedAt && (
            <>
              {' '}
              · submitted {new Date(view.submittedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
            </>
          )}
        </p>
        <SignOut />
      </div>
    </main>
  );
}

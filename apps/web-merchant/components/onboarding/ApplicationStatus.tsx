import type { OnboardingView } from '@payvo/schemas';
import { SignOut } from '@/app/SignOut';

/**
 * Shown once the application is submitted (PENDING_REVIEW) or approved, until the merchant
 * dashboard exists (Phase 9). Not in the prototype; uses the auth screens' state card.
 */
export function ApplicationStatus({ view, email }: { view: OnboardingView; email: string }) {
  const approved = view.merchant.status === 'APPROVED';
  return (
    <main className="setup-state">
      <div className="setup-state-card">
        <div className={`suc-icon ${approved ? 'merchant' : 'reset'}`} aria-hidden>
          {approved ? '✓' : '⏱'}
        </div>
        <h1 className="suc-title">
          {approved ? 'Your account is approved' : 'Application under review'}
        </h1>
        <p className="suc-sub">
          {approved ? (
            <>
              {view.merchant.legalName} is approved on Payvo. Your subscription has started; the
              merchant dashboard is coming soon.
            </>
          ) : (
            <>
              Our compliance team reviews applications within 1–2 business days. We will email{' '}
              <span className="mono">{email}</span> with the outcome.
            </>
          )}
          <br />
          Ref <span className="mono">{view.reference}</span>
          {view.submittedAt && !approved && (
            <>
              {' '}
              · submitted{' '}
              {new Date(view.submittedAt).toLocaleDateString('en-GB', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}
            </>
          )}
        </p>
        <SignOut />
      </div>
    </main>
  );
}

'use client';
import { formatMoney, type CheckoutMethod, type PublicCheckoutView } from '@payvo/schemas';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { PAY_FORM } from '../PayFooter';
import { METHOD_DISPLAY } from '@/lib/methods';

const STEPS = [
  'Payment initiated',
  'Connecting to payment network',
  'Awaiting bank confirmation',
  'Settlement processing',
  'Confirming with merchant',
];
const STEP_MS = 800;

/** Spinner + step list. Steps advance on a timer up to the last one; the parent decides when it ends. */
export function ProcessingScreen({ waitingLong }: { waitingLong: boolean }) {
  const [active, setActive] = useState(2);
  useEffect(() => {
    const id = setInterval(() => setActive((a) => Math.min(a + 1, STEPS.length - 1)), STEP_MS);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="screen active" role="status" aria-live="polite">
      <div className="processing-wrap">
        <div className="processing-spinner" />
        <div className="processing-title">Processing payment…</div>
        <div className="processing-sub">
          {waitingLong ? (
            <>
              Still waiting for confirmation from your bank.
              <br />
              You can keep this page open; the store will be told when it completes.
            </>
          ) : (
            <>
              Please don&apos;t close this window.
              <br />
              This usually takes a few seconds.
            </>
          )}
        </div>
        <div className="processing-steps">
          {STEPS.map((s, i) => (
            <div
              key={s}
              className={`proc-step${i < active ? ' done' : i === active ? ' active' : ''}`}
            >
              <div className="proc-dot" />
              {s}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** A risk rule held the payment for a manual check; the page waits for the decision. */
export function ReviewScreen({ merchant }: { merchant: string }) {
  return (
    <div className="screen active" role="status" aria-live="polite">
      <div className="processing-wrap">
        <div className="processing-spinner" />
        <div className="processing-title">Confirming your payment…</div>
        <div className="processing-sub">
          {merchant}&apos;s payment provider is running a quick security check.
          <br />
          Keep this page open: you&apos;ll continue as soon as it&apos;s done. You have not been
          charged yet.
        </div>
      </div>
    </div>
  );
}

/** The footer button on result screens leaves the checkout. */
function ResultForm({ onLeave, children }: { onLeave: () => void; children: ReactNode }) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onLeave();
  };
  return (
    <form id={PAY_FORM} className="screen active" onSubmit={submit}>
      <div className="result-wrap">{children}</div>
    </form>
  );
}

const dateTime = (iso: string) =>
  new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(iso));
const time = (iso: string) =>
  new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(iso));

export function SuccessScreen({
  session,
  onLeave,
}: {
  session: PublicCheckoutView;
  onLeave: () => void;
}) {
  const p = session.payment;
  return (
    <ResultForm onLeave={onLeave}>
      <div className="result-icon icon-success">✓</div>
      <h1 className="result-title">Payment successful</h1>
      <div className="result-sub">
        Your payment has been confirmed. {session.merchant.name} has been notified.
      </div>
      <div className="result-card">
        <div className="result-row">
          <span className="rk">Amount paid</span>
          <span className="rv" style={{ fontSize: 16, fontWeight: 700, color: 'var(--t)' }}>
            {formatMoney(session.amount, session.currency)}
          </span>
        </div>
        <div className="result-row">
          <span className="rk">Status</span>
          <span className="rv success-color">✓ Confirmed</span>
        </div>
        {p && (
          <>
            <div className="result-row">
              <span className="rk">Transaction ID</span>
              <span className="rv mono" data-testid="payment-id">
                {p.id}
              </span>
            </div>
            <div className="result-row">
              <span className="rk">Payment method</span>
              <span className="rv">{METHOD_DISPLAY[p.method].name}</span>
            </div>
          </>
        )}
        <div className="result-row">
          <span className="rk">Merchant</span>
          <span className="rv">{session.merchant.name}</span>
        </div>
        {p && (
          <div className="result-row">
            <span className="rk">Date &amp; time</span>
            <span className="rv mono" suppressHydrationWarning>
              {dateTime(p.createdAt)}
            </span>
          </div>
        )}
      </div>
    </ResultForm>
  );
}

export function FailureScreen({
  session,
  onRetry,
  onLeave,
}: {
  session: PublicCheckoutView;
  onRetry: (m: CheckoutMethod) => void;
  onLeave: () => void;
}) {
  const reason = session.payment?.failure?.message || 'The payment could not be completed.';
  const retryable = session.status === 'open' ? session.methods : [];
  // Net banking and FPX share a label; show each label once.
  const options = retryable.filter(
    (m, i) =>
      retryable.findIndex((x) => METHOD_DISPLAY[x].retryLabel === METHOD_DISPLAY[m].retryLabel) ===
      i,
  );
  return (
    <ResultForm onLeave={onLeave}>
      <div className="result-icon icon-fail">✕</div>
      <h1 className="result-title">Payment failed</h1>
      <div className="result-sub">Your payment could not be processed. No money was deducted.</div>
      <div className="fail-reason" role="alert">
        <span>⚠</span>
        <span>
          <strong>Reason:</strong> {reason}
        </span>
      </div>
      {options.length > 0 && (
        <>
          <div
            style={{
              fontSize: 11,
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              color: 'var(--t4)',
              marginBottom: '0.5rem',
              width: '100%',
              textAlign: 'left',
            }}
          >
            Try another method
          </div>
          <div className="retry-methods" style={{ width: '100%' }}>
            {options.map((m) => (
              <button key={m} type="button" className="retry-method" onClick={() => onRetry(m)}>
                <span className="retry-method-icon">{METHOD_DISPLAY[m].icon}</span>
                {METHOD_DISPLAY[m].retryLabel}
              </button>
            ))}
          </div>
        </>
      )}
    </ResultForm>
  );
}

export function ExpiredScreen({
  session,
  onLeave,
}: {
  session: PublicCheckoutView;
  onLeave: () => void;
}) {
  return (
    <ResultForm onLeave={onLeave}>
      <div className="result-icon icon-expired">⏱</div>
      <h1 className="result-title">Session expired</h1>
      <div className="result-sub">This checkout session has expired. No payment was made.</div>
      <div className="result-card">
        <div className="result-row">
          <span className="rk">Amount</span>
          <span className="rv">{formatMoney(session.amount, session.currency)}</span>
        </div>
        <div className="result-row">
          <span className="rk">Order</span>
          <span className="rv mono">#{session.reference}</span>
        </div>
        <div className="result-row">
          <span className="rk">Expired at</span>
          <span className="rv mono" suppressHydrationWarning>
            {time(session.expiresAt)}
          </span>
        </div>
      </div>
      <div
        style={{
          fontSize: 12,
          color: 'var(--t3)',
          marginBottom: '1rem',
          textAlign: 'center',
          lineHeight: 1.6,
        }}
      >
        Go back to {session.merchant.name} to start a new checkout.
      </div>
    </ResultForm>
  );
}

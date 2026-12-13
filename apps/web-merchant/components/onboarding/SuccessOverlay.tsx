'use client';
import { useEffect, useRef } from 'react';

export function SuccessOverlay({
  reference,
  email,
  onDone,
}: {
  reference: string;
  email: string;
  onDone: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => button.current?.focus(), []);
  return (
    <div
      className="success-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="success-title"
    >
      <div className="success-inner">
        <div className="success-icon" aria-hidden>
          ✓
        </div>
        <h2 className="success-title" id="success-title">
          Application submitted!
        </h2>
        <p className="success-sub">
          Your merchant onboarding application has been received. Our compliance team will review
          everything within <strong>1-2 business days</strong>. We will email you at{' '}
          <strong>{email}</strong> with the outcome.
        </p>
        <ul className="success-list">
          <li>
            <span className="tick">✓</span> Application received · Ref{' '}
            <span className="success-ref">{reference}</span>
          </li>
          <li>
            <span className="tick">✓</span> Documents queued for compliance review
          </li>
          <li>
            <span className="tick">✓</span> Confirmation email sent to {email}
          </li>
        </ul>
        <button
          ref={button}
          type="button"
          className="btn btn-primary btn-lg btn-block"
          onClick={onDone}
        >
          <span className="lbl">Go to Merchant Dashboard →</span>
        </button>
      </div>
    </div>
  );
}

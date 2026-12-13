'use client';
import { formatCountdown, useSecondsUntil } from '@payvo/ui';
import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { PAY_FORM } from '../PayFooter';
import { BackButton, TestHint } from './common';

const OTP_SECONDS = 5 * 60;

/**
 * Simulated 3-D Secure challenge (test processor only). With Stripe, 3-D Secure runs in Stripe's
 * own window; this screen is never shown for real cards.
 */
export function ThreeDSScreen({
  onBack,
  onVerified,
}: {
  onBack: () => void;
  onVerified: () => void;
}) {
  const [digits, setDigits] = useState<string[]>(Array(6).fill(''));
  const [error, setError] = useState<string | null>(null);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const [deadline] = useState(() => Date.now() + OTP_SECONDS * 1000);
  const left = useSecondsUntil(deadline);

  const complete = (next: string[]) => next.every((d) => d !== '');
  const set = (i: number, raw: string) => {
    const d = raw.replace(/\D/g, '').slice(-1);
    const next = digits.map((x, j) => (j === i ? d : x));
    setDigits(next);
    if (d && i < 5) inputs.current[i + 1]?.focus();
    if (complete(next)) onVerified();
  };
  const back = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[i] && i > 0) inputs.current[i - 1]?.focus();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!complete(digits)) return setError('Enter the 6-digit code from your bank');
    onVerified();
  };

  return (
    <form id={PAY_FORM} className="screen active" onSubmit={submit}>
      <BackButton label="← Back to card" onClick={onBack} />
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--t)', marginBottom: '0.625rem' }}>
        3D Secure Authentication
      </div>
      <div style={{ fontSize: 12, color: 'var(--t3)', marginBottom: '0.875rem' }}>
        Your bank requires additional verification before approving this payment.
      </div>
      <TestHint>
        <strong>Test mode.</strong> Enter any 6 digits.
      </TestHint>
      <div className="tds-browser">
        <div className="tds-browser-bar">
          <span style={{ fontSize: 10, color: 'var(--em)' }}>🔒</span>
          <div className="tds-url">3ds.test-bank.payvo.test/authenticate</div>
        </div>
        <div className="tds-body">
          <div className="tds-bank-logo">🏦</div>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--t)', marginBottom: 3 }}>
            Test Bank Verification
          </div>
          <div style={{ fontSize: 11, color: 'var(--t3)', marginBottom: '0.875rem' }}>
            Enter the one-time code sent to your phone
          </div>
          <div className="tds-otp-wrap" role="group" aria-label="One-time code">
            {digits.map((d, i) => (
              <input
                key={i}
                ref={(el) => {
                  inputs.current[i] = el;
                }}
                className="tds-otp-inp"
                maxLength={1}
                inputMode="numeric"
                autoComplete={i === 0 ? 'one-time-code' : 'off'}
                aria-label={`Digit ${i + 1}`}
                value={d}
                autoFocus={i === 0}
                onChange={(e) => set(i, e.target.value)}
                onKeyDown={(e) => back(i, e)}
              />
            ))}
          </div>
          {error && (
            <div className="field-err show" role="alert" style={{ marginBottom: 6 }}>
              {error}
            </div>
          )}
          <div style={{ fontSize: 10, color: 'var(--t4)' }}>
            OTP expires in{' '}
            <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600, color: 'var(--t2)' }}>
              {formatCountdown(left)}
            </span>
          </div>
        </div>
      </div>
      <div className="info-strip">
        🔒 With a real card, this step happens on your bank&apos;s secure page, not on Payvo.
      </div>
    </form>
  );
}

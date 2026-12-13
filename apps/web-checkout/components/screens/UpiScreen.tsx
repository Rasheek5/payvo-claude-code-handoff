'use client';
import type { CheckoutAction } from '@payvo/schemas';
import { useState, type FormEvent } from 'react';
import { PAY_FORM } from '../PayFooter';
import { BackButton, ScreenLoading, TestHint, TimerPill } from './common';

const HANDLES = ['okaxis', 'oksbi', 'okhdfcbank', 'upi', 'paytm', 'ybl'];

interface Props {
  action: CheckoutAction | null;
  expiresAt: string;
  onBack: () => void;
  /** Test processor: the UPI id the customer entered. */
  onTestPay: (vpa: string) => void;
  /** Razorpay: open its Checkout, where the customer enters their UPI id or picks their app. */
  onVendorPay: () => void;
}

export function UpiScreen({ action, expiresAt, onBack, onTestPay, onVendorPay }: Props) {
  const [name, setName] = useState('');
  const [handle, setHandle] = useState(HANDLES[0]!);
  const [error, setError] = useState<string | null>(null);
  const simulated = action?.type === 'simulator';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!action) return;
    if (!simulated) return onVendorPay();
    if (!/^[A-Za-z0-9._-]{2,}$/.test(name.trim())) return setError('Enter your UPI ID');
    setError(null);
    onTestPay(`${name.trim()}@${handle}`);
  };

  return (
    <form id={PAY_FORM} className="screen active" onSubmit={submit} noValidate>
      <BackButton onClick={onBack} />
      <TimerPill prefix="Expires in" expiresAt={expiresAt} />
      {!action ? (
        <ScreenLoading />
      ) : simulated ? (
        <>
          <TestHint>
            <strong>Test mode.</strong> Any UPI ID succeeds; one starting with <code>fail</code> is
            declined.
          </TestHint>
          <div className="method-section-label">Enter your UPI ID</div>
          <div className="upi-input-wrap">
            <div className="upi-input-row">
              <input
                className="upi-input"
                type="text"
                aria-label="UPI ID"
                placeholder="yourname"
                autoComplete="off"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <span className="upi-at">@</span>
              <select
                aria-label="UPI handle"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  fontSize: 13,
                  fontWeight: 600,
                  color: 'var(--t2)',
                  outline: 'none',
                  cursor: 'pointer',
                }}
              >
                {HANDLES.map((h) => (
                  <option key={h}>{h}</option>
                ))}
              </select>
            </div>
          </div>
          {error && (
            <div
              className="field-err show"
              role="alert"
              style={{ marginTop: -8, marginBottom: 10 }}
            >
              {error}
            </div>
          )}
          <div className="info-strip">
            ℹ A payment request will be sent to your UPI app. Open the app and approve within 5
            minutes.
          </div>
        </>
      ) : (
        <div className="info-strip">
          ℹ Continue to enter your UPI ID or choose your UPI app (PhonePe, GPay, Paytm, BHIM &amp;
          more), then approve the request in the app.
        </div>
      )}
    </form>
  );
}

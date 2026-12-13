'use client';
import { formatMoney, type CheckoutAction, type PublicCheckoutView } from '@payvo/schemas';
import type { FormEvent } from 'react';
import { PAY_FORM } from '../PayFooter';
import { BackButton, ScreenLoading, TestHint, TimerPill } from './common';

/** Decorative test-mode QR from the prototype (finder squares + pattern). Not scannable on purpose. */
const TEST_QR = Array.from({ length: 81 }, (_, i) => {
  const r = Math.floor(i / 9);
  const c = i % 9;
  const finder = (r < 3 && c < 3) || (r < 3 && c > 5) || (r > 5 && c < 3);
  return finder || (Math.sin(i * 1.618 + 42) * 100) % 1 > 0.42;
});

interface Props {
  session: PublicCheckoutView;
  action: CheckoutAction | null;
  onBack: () => void;
  /** "I have completed the payment". */
  onPaid: () => void;
}

export function PayNowScreen({ session, action, onBack, onPaid }: Props) {
  const amount = formatMoney(session.amount, session.currency);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (action) onPaid();
  };
  return (
    <form id={PAY_FORM} className="screen active" onSubmit={submit}>
      <BackButton onClick={onBack} />
      <TimerPill prefix="QR expires in" expiresAt={session.expiresAt} />
      {!action ? (
        <ScreenLoading />
      ) : (
        <>
          {action.type === 'simulator' && (
            <TestHint>
              <strong>Test mode.</strong> This QR is a placeholder. Press the button below to
              simulate a completed payment.
            </TestHint>
          )}
          <div className="qr-box">
            {action.type === 'qr' ? (
              <img className="qr-img" src={action.imageUrl} alt={`PayNow QR code for ${amount}`} />
            ) : (
              <div className="qr-grid" role="img" aria-label="Test QR code">
                {TEST_QR.map((on, i) => (
                  <div
                    key={i}
                    className="qr-cell"
                    style={{ background: on ? 'var(--t)' : 'transparent' }}
                  />
                ))}
              </div>
            )}
          </div>
          <div className="qr-timer">
            Scan with your <strong>banking app</strong> or <strong>PayNow-enabled app</strong>
          </div>
          <div className="qr-instruction">
            <strong style={{ color: 'var(--t2)' }}>How to pay:</strong>
            <br />
            1. Open your banking app → PayNow / Scan &amp; Pay
            <br />
            2. Scan the QR code above
            <br />
            3. Confirm the amount <strong>{amount}</strong>
            <br />
            4. Approve the payment — this page updates automatically
          </div>
        </>
      )}
    </form>
  );
}

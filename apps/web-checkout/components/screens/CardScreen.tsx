'use client';
import type { CheckoutAction } from '@payvo/schemas';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PAY_FORM } from '../PayFooter';
import { BackButton, ScreenLoading, TestHint } from './common';
import { TEST_CARDS } from '@payvo/schemas';
import { formatCardNumber, formatExpiry } from '@/lib/test-cards';
import { loadStripe, type StripeCardElement, type StripeJs } from '@/lib/vendor-sdk';

type ConfirmResult = { error?: { message?: string } };

interface Props {
  action: CheckoutAction | null;
  onBack: () => void;
  /** Test processor: the customer used this test card. */
  onTestCard: (card: (typeof TEST_CARDS)[string]) => void;
  /** Stripe: runs confirmCardPayment (Stripe handles 3-D Secure in its own window). */
  onStripeConfirm: (confirm: () => Promise<ConfirmResult>) => void;
}

export function CardScreen({ action, onBack, onTestCard, onStripeConfirm }: Props) {
  return (
    <div className="screen active">
      <BackButton onClick={onBack} />
      {!action ? (
        <ScreenLoading />
      ) : action.type === 'stripe_card' ? (
        <StripeCardForm
          publishableKey={action.publishableKey}
          clientSecret={action.clientSecret}
          onConfirm={onStripeConfirm}
        />
      ) : (
        <TestCardForm onTestCard={onTestCard} />
      )}
    </div>
  );
}

/** Stripe Elements: the card number, expiry and CVC fields are Stripe iframes. */
function StripeCardForm({
  publishableKey,
  clientSecret,
  onConfirm,
}: {
  publishableKey: string;
  clientSecret: string;
  onConfirm: Props['onStripeConfirm'];
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stripe = useRef<{ js: StripeJs; card: StripeCardElement } | null>(null);
  const [focus, setFocus] = useState(false);
  const [name, setName] = useState('');
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let card: StripeCardElement | undefined;
    let cancelled = false;
    loadStripe(publishableKey).then(
      (js) => {
        if (cancelled || !mountRef.current) return;
        card = js.elements().create('card', {
          hidePostalCode: true,
          style: {
            base: {
              fontFamily: 'Inter, system-ui, sans-serif',
              fontSize: '14px',
              color: '#111827',
              '::placeholder': { color: '#9CA3AF' },
            },
          },
        });
        card.mount(mountRef.current);
        card.on('focus', () => setFocus(true));
        card.on('blur', () => setFocus(false));
        stripe.current = { js, card };
      },
      () => setLoadError(true),
    );
    return () => {
      cancelled = true;
      card?.destroy();
      stripe.current = null;
    };
  }, [publishableKey]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const s = stripe.current;
    if (!s) return;
    onConfirm(() =>
      s.js.confirmCardPayment(clientSecret, {
        payment_method: { card: s.card, billing_details: { name: name.trim() || undefined } },
      }),
    );
  };

  return (
    <form id={PAY_FORM} onSubmit={submit}>
      {loadError && (
        <div className="co-error">
          Card payments could not be loaded. Check your connection and refresh the page.
        </div>
      )}
      <div className="field">
        <label>Card details</label>
        <div ref={mountRef} className={`stripe-field${focus ? ' focus' : ''}`} />
      </div>
      <div className="field">
        <label htmlFor="card-name">Cardholder Name</label>
        <input
          id="card-name"
          type="text"
          placeholder="As on card"
          autoComplete="cc-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="field-hint">Enter name exactly as it appears on your card</div>
      </div>
      <div className="info-strip">
        🔒 Your card details go straight to the card processor over an encrypted connection. Payvo
        never sees or stores your card number.
      </div>
    </form>
  );
}

/**
 * Payvo test processor card form (prototype fields). Only test numbers are accepted, and the
 * number never leaves this page: the checkout reports only the test card's outcome.
 */
function TestCardForm({ onTestCard }: { onTestCard: Props['onTestCard'] }) {
  const [number, setNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvc, setCvc] = useState('');
  const [showCvc, setShowCvc] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const card = TEST_CARDS[number.replace(/\D/g, '')];
    if (!card) return setError('Use one of the test cards listed above.');
    if (!/^\d{2} \/ \d{2}$/.test(expiry) || cvc.length < 3)
      return setError('Enter any future expiry date and any 3-digit CVC.');
    setError(null);
    onTestCard(card);
  };

  return (
    <form id={PAY_FORM} onSubmit={submit} noValidate>
      <TestHint>
        <strong>Test mode.</strong> Use a test card with any future expiry and any CVC:
        {Object.entries(TEST_CARDS).map(([n, c]) => (
          <div key={n}>
            <code>{formatCardNumber(n)}</code> {c.label}
          </div>
        ))}
      </TestHint>
      <div className="field">
        <label htmlFor="card-number">Card Number</label>
        <div className="card-num-wrap field-icon-wrap">
          <input
            id="card-number"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder="1234  5678  9012  3456"
            maxLength={22}
            value={number}
            onChange={(e) => setNumber(formatCardNumber(e.target.value))}
            className={error ? 'err' : undefined}
            style={{
              paddingRight: '6rem',
              fontFamily: 'var(--font-mono)',
              letterSpacing: '0.05em',
            }}
          />
          <div className="card-schemes" aria-hidden>
            <div className="card-scheme-dot scheme-visa">VISA</div>
            <div className="card-scheme-dot scheme-mc">MC</div>
            <div className="card-scheme-dot scheme-amex">AMX</div>
          </div>
        </div>
        {error && (
          <div className="field-err show" role="alert">
            {error}
          </div>
        )}
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor="card-expiry">Expiry Date</label>
          <input
            id="card-expiry"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder="MM / YY"
            maxLength={7}
            value={expiry}
            onChange={(e) => setExpiry(formatExpiry(e.target.value))}
            style={{ fontFamily: 'var(--font-mono)' }}
          />
        </div>
        <div className="field">
          <label htmlFor="card-cvc">CVV / CVC</label>
          <div className="field-icon-wrap">
            <input
              id="card-cvc"
              type={showCvc ? 'text' : 'password'}
              inputMode="numeric"
              autoComplete="off"
              placeholder="•••"
              maxLength={4}
              value={cvc}
              onChange={(e) => setCvc(e.target.value.replace(/\D/g, ''))}
              style={{ fontFamily: 'var(--font-mono)', paddingRight: '2.25rem' }}
            />
            <button
              type="button"
              className="field-eye"
              onClick={() => setShowCvc((v) => !v)}
              aria-label={showCvc ? 'Hide CVC' : 'Show CVC'}
              style={{ background: 'none', border: 'none' }}
            >
              👁
            </button>
          </div>
        </div>
      </div>
      <div className="field">
        <label htmlFor="card-name">Cardholder Name</label>
        <input
          id="card-name"
          type="text"
          placeholder="As on card"
          autoComplete="off"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="field-hint">Enter name exactly as it appears on your card</div>
      </div>
      <div className="info-strip">
        🔒 Test mode: card numbers stay in your browser and are never sent anywhere.
      </div>
    </form>
  );
}

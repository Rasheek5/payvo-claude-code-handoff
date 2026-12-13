'use client';
import {
  COUNTRY_NAMES,
  MANDATE_COUNTRY,
  MANDATE_FREQUENCY_LABELS,
  PAYMENT_METHOD_INFO,
  formatAmount,
  formatMoney,
  type PublicMandateView,
} from '@payvo/schemas';
import { useEffect, useState, type FormEvent } from 'react';
import { PayFooter, PAY_FORM } from '../PayFooter';
import { Sheet } from '../Sheet';
import { TestHint } from '../screens/common';
import { mandateApi } from '@/lib/mandate-api';

/** While the bank has the customer, ask Payvo for the outcome this often. */
const POLL_MS = 5_000;

const date = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z0-9]/.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || 'P';

/**
 * Hosted mandate authorisation (payvo-checkout.html #screen-egiro): mandate details, setup steps
 * and the bank list. The customer then authorises at their bank (or, on the test processor,
 * with approve / decline buttons). Owner decision 2026-12-13: no first payment is taken here.
 */
export function MandatePage({ initial }: { initial: PublicMandateView }) {
  const [m, setM] = useState(initial);
  const [bank, setBank] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const waitingForBank = m.status === 'pending' && m.bank !== null;

  useEffect(() => {
    if (!waitingForBank) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      void mandateApi.sync(m.id).then((res) => res.ok && setM(res.data));
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [waitingForBank, m.id]);

  async function authorise(e: FormEvent) {
    e.preventDefault();
    if (!bank) return setError('Select your bank to continue');
    setBusy(true);
    setError(null);
    const res = await mandateApi.authorise(m.id, bank);
    if (!res.ok) {
      setBusy(false);
      return setError(res.error.message);
    }
    if (res.data.action?.type === 'redirect') return window.location.assign(res.data.action.url);
    setBusy(false);
    setM(res.data.mandate);
  }

  async function simulate(outcome: 'approve' | 'decline') {
    setBusy(true);
    setError(null);
    const res = await mandateApi.simulate(m.id, outcome);
    setBusy(false);
    if (res.ok) setM(res.data);
    else setError(res.error.message);
  }

  async function check(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await mandateApi.sync(m.id);
    setBusy(false);
    if (res.ok) setM(res.data);
    else setError(res.error.message);
  }

  const leave = (e: FormEvent) => {
    e.preventDefault();
    if (m.returnUrl) window.location.assign(m.returnUrl);
  };

  const method = PAYMENT_METHOD_INFO[m.method].label;
  const max = formatMoney(m.maxAmount, m.currency);
  const bankName = m.bank ?? m.banks.find((b) => b.id === bank)?.name ?? null;

  let body: React.ReactNode;
  let footer: React.ReactNode = null;
  if (m.status === 'active') {
    body = (
      <form id={PAY_FORM} className="screen active" onSubmit={leave}>
        <div className="result-wrap">
          <div className="result-icon icon-success">✓</div>
          <div className="result-title">Direct debit set up</div>
          <div className="result-sub">
            {m.merchant.name} can now collect up to {max}{' '}
            {MANDATE_FREQUENCY_LABELS[m.frequency].toLowerCase()} from your account. You can cancel
            it with your bank at any time.
          </div>
        </div>
      </form>
    );
    footer = m.returnUrl && (
      <PayFooter label={`Return to ${m.merchant.name}`} disabled={false} loading={false} />
    );
  } else if (m.status !== 'pending') {
    body = (
      <form id={PAY_FORM} className="screen active" onSubmit={leave}>
        <div className="result-wrap">
          <div className="result-icon icon-fail">✕</div>
          <div className="result-title">
            {m.status === 'canceled'
              ? 'Mandate cancelled'
              : m.status === 'expired'
                ? 'Mandate expired'
                : 'Direct debit not set up'}
          </div>
          <div className="result-sub">
            {m.failure?.message ?? `This mandate is ${m.status}.`} Ask {m.merchant.name} for a new
            link if you still want to set it up.
          </div>
        </div>
      </form>
    );
    footer = m.returnUrl && (
      <PayFooter label={`Return to ${m.merchant.name}`} disabled={false} loading={false} />
    );
  } else if (waitingForBank) {
    body = (
      <form id={PAY_FORM} className="screen active" onSubmit={(e) => void check(e)}>
        <div className="processing-wrap" role="status" aria-live="polite">
          <div className="processing-spinner" />
          <div className="processing-title">Waiting for {bankName}…</div>
          <div className="processing-sub">
            Approve the mandate in your bank&apos;s app or internet banking.
            <br />
            This page updates when your bank confirms.
          </div>
        </div>
        {m.mode === 'test' && (
          <>
            <TestHint>
              <strong>Test mode.</strong> No bank is involved. Choose how the bank responds.
            </TestHint>
            <div className="sim-actions">
              <button
                type="button"
                className="retry-method sim-btn"
                disabled={busy}
                onClick={() => void simulate('decline')}
              >
                ✕ Decline
              </button>
              <button
                type="button"
                className="retry-method sim-btn"
                disabled={busy}
                onClick={() => void simulate('approve')}
              >
                ✓ Approve
              </button>
            </div>
          </>
        )}
      </form>
    );
    footer = <PayFooter label="Check status" disabled={false} loading={busy} />;
  } else {
    body = (
      <form id={PAY_FORM} className="screen active" onSubmit={(e) => void authorise(e)} noValidate>
        <div className="info-strip">
          📋 {method} is a direct debit mandate. You authorise {m.merchant.name} to debit your bank
          account automatically through Payvo. Set up once: no action needed for future payments.
        </div>

        <div className="mandate-detail">
          <div className="mandate-detail-label">Mandate Details</div>
          <Row k="Merchant" v={m.merchant.name} />
          <Row k="Reference" v={m.reference} />
          {m.description && <Row k="For" v={m.description} />}
          <Row k="Frequency" v={MANDATE_FREQUENCY_LABELS[m.frequency]} />
          <Row k="Max amount" v={max} strong />
          <Row k="Valid until" v={m.validUntil ? date(m.validUntil) : 'Until you cancel'} />
        </div>

        <div className="method-section-label">Setup steps</div>
        <div className="mandate-steps">
          <Step n={1}>
            Select your bank and log in with your <strong>internet banking credentials</strong>
          </Step>
          <Step n={2}>Authorise the mandate: review the amount, merchant and validity</Step>
          <Step n={3}>
            Return here: {m.merchant.name} can then collect <strong>up to {max}</strong> per payment
          </Step>
        </div>

        <div className="method-section-label">
          Choose your bank ({COUNTRY_NAMES[MANDATE_COUNTRY[m.method]]})
        </div>
        <div className="mandate-banks" role="radiogroup" aria-label="Banks">
          {m.banks.map((b) => (
            <button
              key={b.id}
              type="button"
              role="radio"
              aria-checked={b.id === bank}
              className={`bank-item${b.id === bank ? ' selected' : ''}`}
              onClick={() => {
                setBank(b.id);
                setError(null);
              }}
            >
              <div className="bank-logo" aria-hidden>
                🏦
              </div>
              <div className="bank-name">{b.name}</div>
            </button>
          ))}
        </div>

        <div className="secure-note">
          🔒 Your bank credentials are entered{' '}
          <strong>directly on your bank&apos;s secure page</strong>: Payvo never sees your banking
          login.
        </div>
      </form>
    );
    footer = (
      <PayFooter
        label={bankName ? `Continue to ${bankName}` : 'Select your bank'}
        disabled={!bank}
        loading={busy}
      />
    );
  }

  return (
    <Sheet label="Direct debit mandate">
      <header className="co-header">
        <div className="co-merchant-row">
          <div className="co-merchant-logo" aria-hidden>
            {initials(m.merchant.name)}
          </div>
          <div>
            <div className="co-merchant-name">{m.merchant.name}</div>
            <div className="co-merchant-url">{method} direct debit</div>
          </div>
          <div className="co-secure">
            <div className="co-secure-dot" />
            Secured by Payvo
          </div>
        </div>
        <div className="co-amount-row">
          <div className="co-currency">{m.currency}</div>
          <div className="co-amount" data-testid="mandate-max">
            {formatAmount(m.maxAmount, m.currency)}
          </div>
        </div>
        <div className="co-order">
          Up to this amount · {MANDATE_FREQUENCY_LABELS[m.frequency]}
          {m.mode === 'test' && ' · Test mode'}
        </div>
      </header>
      <div className="co-body">
        <h1 className="sr-only">Set up a direct debit for {m.merchant.name}</h1>
        {body}
        {error && (
          <div className="field-err show" role="alert">
            {error}
          </div>
        )}
      </div>
      {footer}
    </Sheet>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="mandate-row">
      <span className="mandate-key">{k}</span>
      <span className={`mandate-val${strong ? ' strong' : ''}`}>{v}</span>
    </div>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <div className="mandate-step">
      <div className="mandate-step-num">{n}</div>
      <div className="mandate-step-text">{children}</div>
    </div>
  );
}

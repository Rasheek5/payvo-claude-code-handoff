'use client';
import { CHECKOUT_BANKS, type BankMethod } from '@payvo/schemas';
import { useMemo, useState, type FormEvent } from 'react';
import { PAY_FORM } from '../PayFooter';
import { BackButton } from './common';

/** FPX / Net Banking: pick a bank, then continue to it. */
export function BankScreen({
  method,
  onBack,
  onContinue,
}: {
  method: BankMethod;
  onBack: () => void;
  onContinue: (bank: { id: string; name: string }) => void;
}) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const banks = CHECKOUT_BANKS[method];
  const shown = useMemo(
    () => banks.filter((b) => b.name.toLowerCase().includes(query.trim().toLowerCase())),
    [banks, query],
  );
  const chosen = banks.find((b) => b.id === selected);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!chosen) return setError('Select your bank to continue');
    onContinue(chosen);
  };

  return (
    <form id={PAY_FORM} className="screen active" onSubmit={submit}>
      <BackButton onClick={onBack} />
      <div className="method-section-label">Select your bank</div>
      <div className="bank-search-wrap">
        <span className="bank-search-icon" aria-hidden>
          🔍
        </span>
        <input
          className="bank-search"
          placeholder="Search bank..."
          aria-label="Search bank"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="bank-grid" role="radiogroup" aria-label="Banks">
        {shown.map((b) => (
          <button
            key={b.id}
            type="button"
            role="radio"
            aria-checked={b.id === selected}
            className={`bank-item${b.id === selected ? ' selected' : ''}`}
            onClick={() => {
              setSelected(b.id);
              setError(null);
            }}
          >
            <div className="bank-logo" aria-hidden>
              🏦
            </div>
            <div className="bank-name">{b.name}</div>
          </button>
        ))}
        {!shown.length && <div className="co-empty">No bank matches “{query}”.</div>}
      </div>
      {error && (
        <div className="field-err show" role="alert" style={{ marginTop: 8 }}>
          {error}
        </div>
      )}
      {chosen && (
        <div
          style={{
            marginTop: '0.75rem',
            background: 'var(--ems)',
            border: '1px solid #A7F3D0',
            borderRadius: 'var(--r)',
            padding: '0.6rem 0.875rem',
            fontSize: 12,
            color: 'var(--em)',
            fontWeight: 500,
          }}
        >
          ✓ {chosen.name} selected — you will be redirected to your bank&apos;s login page
        </div>
      )}
    </form>
  );
}

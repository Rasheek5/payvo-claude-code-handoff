'use client';
import { useState, type FormEvent } from 'react';
import type { Currency } from '@payvo/schemas';
import { Alert, Button, Modal, TextField, parseAmount, toInput } from '@payvo/ui';
import { BILLING_CURRENCIES } from '@/lib/billing-format';

type Amounts = Partial<Record<Currency, number>>;

/**
 * One amount per currency (no FX, so never one amount converted), blank = none. Used for
 * auto-approve limits and high-value alert thresholds. `onSave` returns an error message or nothing.
 */
export function CurrencyAmountsModal({
  title,
  subtitle,
  fieldLabel,
  blank,
  saveLabel,
  initial,
  onClose,
  onSave,
}: {
  title: string;
  subtitle: string;
  /** e.g. "limit" → "SGD limit". */
  fieldLabel: string;
  /** Placeholder for an empty field, e.g. "No limit". */
  blank: string;
  saveLabel: string;
  initial: Amounts;
  onClose: () => void;
  onSave: (amounts: Amounts) => Promise<string | void>;
}) {
  const [text, setText] = useState(() => Object.fromEntries(BILLING_CURRENCIES.map((c) => [c, toInput(initial[c], c)])) as Record<Currency, string>);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    const amounts: Amounts = {};
    for (const c of BILLING_CURRENCIES) {
      const minor = parseAmount(text[c], c);
      if (minor === null) continue;
      if (!(minor > 0)) return setError(`Enter a valid ${c} amount, or leave it blank`);
      amounts[c] = minor;
    }
    setBusy(true);
    const failure = await onSave(amounts);
    setBusy(false);
    if (failure) setError(failure);
  }

  return (
    <Modal title={title} subtitle={subtitle} onClose={onClose} dismissible={!busy}>
      <form className="modal-body" onSubmit={save} noValidate>
        {error && <Alert tone="err">{error}</Alert>}
        <div className="field-row">
          {BILLING_CURRENCIES.map((c) => (
            <TextField key={c} label={`${c} ${fieldLabel}`} inputMode="decimal" placeholder={blank} value={text[c]} onChange={(e) => setText({ ...text, [c]: e.target.value })} />
          ))}
        </div>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {saveLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

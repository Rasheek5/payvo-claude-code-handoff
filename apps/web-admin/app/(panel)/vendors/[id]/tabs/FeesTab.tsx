'use client';
import { useRef, useState } from 'react';
import {
  CURRENCIES,
  COUNTRY_CURRENCY,
  PAYMENT_METHOD_INFO,
  type Currency,
  type PaymentMethod,
  type VendorDetail,
} from '@payvo/schemas';
import { Button, Card } from '@payvo/ui';
import { fieldErrors } from '@payvo/ui/auth';
import { useApiAction } from '@/lib/use-api-action';

interface Row {
  /** Stable React key: rows can be added and removed. */
  key: number;
  method: PaymentMethod;
  currency: Currency;
  percent: string;
  fixed: string;
}

/**
 * The vendor's fees, one row per method and payment currency (owner decision 2026-12-13): a
 * payment uses the fee for its own method and currency, so the fixed part is always in the
 * payment's currency. The whole schedule is saved at once.
 */
export function FeesTab({
  vendor,
  editable,
  notify,
}: {
  vendor: VendorDetail;
  editable: boolean;
  notify: (msg: string) => void;
}) {
  const run = useApiAction();
  // The vendor's local currencies first, then the rest (e.g. USD routes).
  const local = [...new Set(vendor.countries.map((c) => COUNTRY_CURRENCY[c]))];
  const currencies = [...local, ...CURRENCIES.filter((c) => !local.includes(c))];
  const [rows, setRows] = useState<Row[]>(() => vendor.fees.map((f, i) => ({ ...f, key: i })));
  const nextKey = useRef(vendor.fees.length);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const update = (key: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  /**
   * Adds the next method/currency pair without a fee (every method in local currencies first),
   * so a new row never starts as a duplicate.
   */
  function addRow() {
    const used = new Set(rows.map((r) => `${r.method}:${r.currency}`));
    for (const currency of currencies)
      for (const method of vendor.methods)
        if (!used.has(`${method}:${currency}`))
          return setRows((rs) => [
            ...rs,
            { key: nextKey.current++, method, currency, percent: '', fixed: '0' },
          ]);
  }

  async function save() {
    setBusy(true);
    setErrors({});
    setFormError(null);
    const res = await run('PUT', `/admin/vendors/${vendor.id}/fees`, {
      fees: rows.map(({ method, currency, percent, fixed }) => ({
        method,
        currency,
        percent,
        fixed,
      })),
    });
    setBusy(false);
    if (res.ok) return notify('Fee schedule saved');
    // Errors refer to row positions ("fees.2.percent"); map them to row keys.
    const mapped: Record<string, string> = {};
    for (const [path, msg] of Object.entries(fieldErrors(res.error))) {
      const m = /^fees\.(\d+)\.(\w+)$/.exec(path);
      const row = m && rows[Number(m[1])];
      if (row) mapped[`${row.key}.${m[2]}`] = msg;
      else setFormError(msg);
    }
    setErrors(mapped);
    if (res.error.code !== 'VALIDATION_FAILED') setFormError(res.error.message);
  }

  return (
    <Card
      title="Fee schedule"
      subtitle="What this vendor charges Payvo, per method and payment currency. Each transaction stores the fee in effect when it's processed, so edits never change past transactions."
    >
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Method</th>
              <th>Payments in</th>
              <th>Percent</th>
              <th>Fixed</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const name = `${r.method} ${r.currency}`;
              return (
                <tr key={r.key}>
                  <td>
                    <select
                      className="cell-input"
                      value={r.method}
                      disabled={!editable}
                      onChange={(e) => update(r.key, { method: e.target.value as PaymentMethod })}
                      aria-label={`Fee ${i + 1} method`}
                    >
                      {vendor.methods.map((m) => (
                        <option key={m} value={m}>
                          {PAYMENT_METHOD_INFO[m].label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select
                      className="cell-input"
                      value={r.currency}
                      disabled={!editable}
                      onChange={(e) => update(r.key, { currency: e.target.value as Currency })}
                      aria-label={`${name} currency`}
                    >
                      {currencies.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <Cell
                      value={r.percent}
                      suffix="%"
                      placeholder="2.9"
                      disabled={!editable}
                      error={errors[`${r.key}.percent`]}
                      onChange={(percent) => update(r.key, { percent })}
                      label={`${name} percent`}
                    />
                  </td>
                  <td>
                    <Cell
                      value={r.fixed}
                      suffix={r.currency}
                      placeholder="0.30"
                      disabled={!editable}
                      error={errors[`${r.key}.fixed`]}
                      onChange={(fixed) => update(r.key, { fixed })}
                      label={`${name} fixed fee`}
                    />
                  </td>
                  <td className="td-actions">
                    {editable && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Remove ${name} fee`}
                        onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                      >
                        ✕
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="tbl-empty">
                  {vendor.methods.length === 0
                    ? 'This vendor has no payment methods yet.'
                    : 'No fees yet. Payments are only routed to this vendor in currencies it has a fee for.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {formError && (
        <div className="cell-err" style={{ padding: '0 1.25rem' }}>
          {formError}
        </div>
      )}
      {editable && vendor.methods.length > 0 && (
        <div className="card-foot">
          <Button size="sm" variant="default" onClick={addRow}>
            + Add fee
          </Button>
          <Button size="sm" loading={busy} onClick={() => void save()}>
            Save fees
          </Button>
        </div>
      )}
    </Card>
  );
}

function Cell({
  value,
  onChange,
  placeholder,
  suffix,
  disabled,
  error,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  suffix?: string;
  disabled: boolean;
  error?: string;
  label: string;
}) {
  return (
    <>
      <input
        className={`cell-input${error ? ' err' : ''}`}
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        aria-invalid={error ? true : undefined}
      />
      {suffix && <span className="td-sub"> {suffix}</span>}
      {error && <div className="cell-err">{error}</div>}
    </>
  );
}

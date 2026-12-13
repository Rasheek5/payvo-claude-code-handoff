'use client';
import { useState } from 'react';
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
  method: PaymentMethod;
  priced: boolean;
  percent: string;
  fixed: string;
  currency: Currency;
}

/** One row per supported method; unticked rows have no fee configured. The whole schedule is saved at once. */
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
  const defaultCurrency = COUNTRY_CURRENCY[vendor.countries[0] ?? 'SG'];
  const [rows, setRows] = useState<Row[]>(() =>
    vendor.methods.map((method) => {
      const fee = vendor.fees.find((f) => f.method === method);
      return fee
        ? { ...fee, priced: true }
        : { method, priced: false, percent: '', fixed: '0', currency: defaultCurrency };
    }),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const update = (i: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const priced = rows.filter((r) => r.priced);

  async function save() {
    setBusy(true);
    setErrors({});
    const res = await run('PUT', `/admin/vendors/${vendor.id}/fees`, {
      fees: priced.map(({ method, percent, fixed, currency }) => ({
        method,
        percent,
        fixed,
        currency,
      })),
    });
    setBusy(false);
    if (res.ok) return notify('Fee schedule saved');
    // Errors refer to positions in the submitted (priced-only) list; map them back to methods.
    const byIndex = fieldErrors(res.error);
    const mapped: Record<string, string> = {};
    for (const [path, msg] of Object.entries(byIndex)) {
      const m = /^fees\.(\d+)\.(\w+)$/.exec(path);
      if (m) mapped[`${priced[Number(m[1])]!.method}.${m[2]}`] = msg;
    }
    setErrors(mapped);
    if (!Object.keys(mapped).length) notify(res.error.message);
  }

  return (
    <Card
      title="Fee schedule"
      subtitle="What this vendor charges Payvo. Each transaction stores the fee in effect when it's processed, so edits never change past transactions."
    >
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Method</th>
              <th>Percent</th>
              <th>Fixed</th>
              <th>Currency</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.method}>
                <td>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={r.priced}
                      disabled={!editable}
                      onChange={(e) => update(i, { priced: e.target.checked })}
                      aria-label={`Charge a fee for ${PAYMENT_METHOD_INFO[r.method].label}`}
                    />
                    <span className="td-bold">{PAYMENT_METHOD_INFO[r.method].label}</span>
                  </label>
                </td>
                <td>
                  <Cell
                    value={r.percent}
                    suffix="%"
                    placeholder="2.9"
                    disabled={!editable || !r.priced}
                    error={errors[`${r.method}.percent`]}
                    onChange={(percent) => update(i, { percent })}
                    label={`${r.method} percent`}
                  />
                </td>
                <td>
                  <Cell
                    value={r.fixed}
                    placeholder="0.30"
                    disabled={!editable || !r.priced}
                    error={errors[`${r.method}.fixed`]}
                    onChange={(fixed) => update(i, { fixed })}
                    label={`${r.method} fixed fee`}
                  />
                </td>
                <td>
                  <select
                    className="cell-input"
                    value={r.currency}
                    disabled={!editable || !r.priced}
                    onChange={(e) => update(i, { currency: e.target.value as Currency })}
                    aria-label={`${r.method} fee currency`}
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="tbl-empty">
                  This vendor has no payment methods yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {editable && rows.length > 0 && (
        <div className="card-foot">
          <span className="card-foot-info">
            {priced.length} of {rows.length} methods priced
          </span>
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

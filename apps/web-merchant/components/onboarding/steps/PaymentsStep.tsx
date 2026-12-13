'use client';
import {
  ACCEPT_COUNTRIES,
  AVERAGE_TRANSACTION_VALUES,
  CHARGEBACK_RATES,
  COUNTRY_METHODS,
  COUNTRY_NAMES,
  CURRENCIES,
  PAYMENT_METHODS,
  PAYMENT_METHOD_INFO,
  PAYMENT_VOLUMES,
  REFUND_WINDOWS,
  type Country,
  type MethodKind,
} from '@payvo/schemas';
import { SelectField, TextAreaField } from '@payvo/ui';
import { InfoBox, Opt, Req } from '../labels';
import type { Errors, PaymentsDraft } from '../model';

const GROUPS: { kind: MethodKind; title: string }[] = [
  { kind: 'Card', title: 'Cards' },
  { kind: 'Bank Transfer', title: 'Bank Transfer & UPI' },
  { kind: 'Online Banking', title: 'Online Banking' },
  { kind: 'Recurring', title: 'Direct Debit' },
];

export function PaymentsStep({
  draft,
  errors,
  country,
  onChange,
}: {
  draft: PaymentsDraft;
  errors: Errors;
  country: Country;
  onChange: (d: PaymentsDraft) => void;
}) {
  const methods = draft.methods ?? [];
  const toggle = (m: string) =>
    onChange({
      ...draft,
      methods: methods.includes(m) ? methods.filter((x) => x !== m) : [...methods, m],
    });
  const bind = (key: Exclude<keyof PaymentsDraft, 'methods'>) => ({
    value: draft[key] ?? '',
    error: errors[key],
    onChange: (e: { target: { value: string } }) => onChange({ ...draft, [key]: e.target.value }),
  });

  return (
    <>
      <section className="section">
        <h2 className="section-title">Payment Methods to Enable</h2>
        <p className="section-note">
          Select all methods you want to accept. Only methods available in your country will be
          activated.
        </p>
        {errors.methods && (
          <InfoBox tone="red" icon="⚠">
            {errors.methods}
          </InfoBox>
        )}
        {GROUPS.map((g) => (
          <div className="method-group" key={g.kind}>
            <div className="subsection-title">{g.title}</div>
            <div className="method-grid">
              {PAYMENT_METHODS.filter((m) => PAYMENT_METHOD_INFO[m].kind === g.kind).map((m) => {
                const on = methods.includes(m);
                const local = COUNTRY_METHODS[country].includes(m);
                return (
                  <label key={m} className={`method-pill${on ? ' sel' : ''}`}>
                    <input type="checkbox" checked={on} onChange={() => toggle(m)} />
                    {PAYMENT_METHOD_INFO[m].label}
                    {!local && <span className="na">· not in {COUNTRY_NAMES[country]}</span>}
                  </label>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      <section className="section">
        <h2 className="section-title">Transaction Volumes</h2>
        <div className="field-grid fg-2">
          <SelectField label={<Req>Expected Monthly Volume</Req>} {...bind('monthlyVolume')}>
            <option value="">Select range...</option>
            {PAYMENT_VOLUMES.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </SelectField>
          <SelectField label={<Req>Average Transaction Value</Req>} {...bind('averageTransaction')}>
            <option value="">Select range...</option>
            {AVERAGE_TRANSACTION_VALUES.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </SelectField>
          <SelectField label={<Req>Peak Transaction Currency</Req>} {...bind('peakCurrency')}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </SelectField>
          <SelectField
            label={<Req>Countries to Accept Payments From</Req>}
            {...bind('acceptCountries')}
          >
            <option value="">Select...</option>
            {ACCEPT_COUNTRIES.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </SelectField>
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">Refund &amp; Chargeback Policy</h2>
        <div className="field-grid fg-2">
          <SelectField label="Refund Window" {...bind('refundWindow')}>
            <option value="">Select...</option>
            {REFUND_WINDOWS.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </SelectField>
          <SelectField label="Estimated Chargeback Rate" {...bind('chargebackRate')}>
            <option value="">Select...</option>
            {CHARGEBACK_RATES.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </SelectField>
          <TextAreaField
            className="full"
            label={<Opt>Additional Notes</Opt>}
            maxLength={2000}
            placeholder="Any special requirements, seasonal spikes, or notes for our compliance team..."
            {...bind('notes')}
          />
        </div>
      </section>
    </>
  );
}

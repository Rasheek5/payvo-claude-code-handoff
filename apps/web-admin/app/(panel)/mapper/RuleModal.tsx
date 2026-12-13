'use client';
import { useState, type FormEvent } from 'react';
import {
  COUNTRY_FLAGS,
  COUNTRY_NAMES,
  PAYMENT_METHOD_INFO,
  countrySchema,
  type Country,
  type Currency,
  type PaymentMethod,
  type RoutingRuleView,
  type VendorSummary,
} from '@payvo/schemas';
import { Alert, Button, Modal, ModalBody, SelectField, Toggle } from '@payvo/ui';
import { fieldErrors } from '@payvo/ui/auth';
import { currenciesFor, methodsFor, vendorsFor } from '@/lib/routing-format';
import { useApiAction } from '@/lib/use-api-action';

/** Add or edit a rule. Country, method and currency identify a rule, so they're fixed when editing. */
export function RuleModal({
  rule,
  vendors,
  defaultCountry,
  onClose,
  onSaved,
}: {
  rule?: RoutingRuleView;
  vendors: VendorSummary[];
  defaultCountry: Country | null;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const run = useApiAction();
  const editing = !!rule;
  const [country, setCountry] = useState<Country>(rule?.country ?? defaultCountry ?? 'SG');
  const [method, setMethod] = useState<PaymentMethod>(rule?.method ?? methodsFor(country)[0]!);
  const [currency, setCurrency] = useState<Currency>(rule?.currency ?? currenciesFor(country)[0]!);
  const [primary, setPrimary] = useState(rule?.primary.id ?? '');
  const [fallback, setFallback] = useState(rule?.fallback?.id ?? '');
  const [enabled, setEnabled] = useState(rule?.enabled ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const eligible = vendorsFor(vendors, country, method);
  const changeCountry = (c: Country) => {
    setCountry(c);
    setMethod(methodsFor(c)[0]!);
    setCurrency(currenciesFor(c)[0]!);
    setPrimary('');
    setFallback('');
  };
  const changeMethod = (m: PaymentMethod) => {
    setMethod(m);
    setPrimary('');
    setFallback('');
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    const body = {
      country,
      method,
      currency,
      primaryVendorId: primary,
      fallbackVendorId: fallback || null,
      enabled,
    };
    const res = editing
      ? await run('PUT', `/admin/routing/rules/${rule.id}`, body)
      : await run('POST', '/admin/routing/rules', body);
    setBusy(false);
    if (res.ok) {
      onSaved(editing ? 'Rule updated' : 'Rule added');
      onClose();
    } else if (res.error.issues?.length) setErrors(fieldErrors(res.error));
    else setFormError(res.error.message);
  }

  const vendorOption = (v: VendorSummary) => (
    <option key={v.id} value={v.id}>
      {v.name}
      {v.status === 'ACTIVE' ? '' : ` (${v.status.toLowerCase()})`}
    </option>
  );

  return (
    <Modal
      title={editing ? 'Edit routing rule' : 'Add routing rule'}
      onClose={onClose}
      dismissible={!busy}
    >
      <form onSubmit={(e) => void submit(e)} noValidate>
        <ModalBody>
          <SelectField
            label="Country"
            value={country}
            disabled={editing}
            onChange={(e) => changeCountry(e.target.value as Country)}
            error={errors.country}
          >
            {countrySchema.options.map((c) => (
              <option key={c} value={c}>
                {COUNTRY_FLAGS[c]} {COUNTRY_NAMES[c]}
              </option>
            ))}
          </SelectField>
          <div className="field-row">
            <SelectField
              label="Method"
              value={method}
              disabled={editing}
              onChange={(e) => changeMethod(e.target.value as PaymentMethod)}
              error={errors.method}
            >
              {methodsFor(country).map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_INFO[m].label}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Currency"
              value={currency}
              disabled={editing}
              onChange={(e) => setCurrency(e.target.value as Currency)}
              error={errors.currency}
            >
              {currenciesFor(country).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </SelectField>
          </div>
          <SelectField
            label="Primary vendor"
            value={primary}
            onChange={(e) => {
              setPrimary(e.target.value);
              if (e.target.value === fallback) setFallback('');
            }}
            error={errors.primaryVendorId}
            hint={
              eligible.length
                ? undefined
                : 'No vendor supports this method in this country yet. Add it on the vendor first.'
            }
          >
            <option value="" disabled>
              Choose a vendor…
            </option>
            {eligible.map(vendorOption)}
          </SelectField>
          <SelectField
            label="Fallback vendor"
            value={fallback}
            onChange={(e) => setFallback(e.target.value)}
            error={errors.fallbackVendorId}
            hint="Tried when the primary is paused or unavailable."
          >
            <option value="">No fallback</option>
            {eligible.filter((v) => v.id !== primary).map(vendorOption)}
          </SelectField>
          <div className="row-between">
            <span className="legend" id="rule-enabled">
              Rule enabled
            </span>
            <Toggle checked={enabled} onChange={setEnabled} label="Rule enabled" />
          </div>
          {formError && <Alert tone="err">{formError}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} disabled={!primary}>
            {editing ? 'Save rule' : 'Add rule'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

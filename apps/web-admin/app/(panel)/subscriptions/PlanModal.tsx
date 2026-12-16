'use client';
import { useState, type FormEvent } from 'react';
import type { Currency, PlanFeature, PlanInput, PlanView } from '@payvo/schemas';
import { Alert, Button, Modal, ModalBody, TextAreaField, TextField, Toggle } from '@payvo/ui';
import { fieldErrors } from '@payvo/ui/auth';
import { useApiAction } from '@payvo/ui/views';
import { parseAmount, toInput } from '@payvo/ui';
import { BILLING_CURRENCIES } from '@/lib/billing-format';

type PriceText = Record<Currency, { monthly: string; annual: string }>;

/** One feature per line; a leading "-" marks a feature the plan does not include. */
const featuresToText = (features: PlanFeature[]) =>
  features.map((f) => (f.included ? f.text : `- ${f.text}`)).join('\n');
const textToFeatures = (text: string): PlanFeature[] =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => (/^[-✕]/.test(l) ? { text: l.replace(/^[-✕]\s*/, ''), included: false } : { text: l, included: true }));

/**
 * "Edit Plan" and "+ Add Custom Plan" (docs/03 §1): name, local prices (monthly / annual per
 * currency), features one per line, transaction limit and the active switch. A currency left
 * blank is not offered; annual defaults to 10 × monthly (docs/01).
 */
export function PlanModal({
  plan,
  onClose,
  onSaved,
}: {
  plan: PlanView | null;
  onClose: () => void;
  onSaved: (p: PlanView) => void;
}) {
  const run = useApiAction();
  const [name, setName] = useState(plan?.name ?? '');
  const [features, setFeatures] = useState(featuresToText(plan?.features ?? []));
  const [limit, setLimit] = useState(plan?.monthlyTransactionLimit?.toString() ?? '');
  const [active, setActive] = useState(plan?.active ?? true);
  const [prices, setPrices] = useState<PriceText>(
    () =>
      Object.fromEntries(
        BILLING_CURRENCIES.map((c) => [
          c,
          { monthly: toInput(plan?.prices[c]?.monthly, c), annual: toInput(plan?.prices[c]?.annual, c) },
        ]),
      ) as PriceText,
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const setPrice = (c: Currency, key: 'monthly' | 'annual', value: string) =>
    setPrices((p) => ({ ...p, [c]: { ...p[c], [key]: value } }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const local: Record<string, string> = {};
    const priceList: PlanInput['prices'] = [];
    for (const c of BILLING_CURRENCIES) {
      const monthly = parseAmount(prices[c].monthly, c);
      const annualText = parseAmount(prices[c].annual, c);
      if (monthly === null && annualText === null) continue;
      const annual = annualText ?? (monthly === null ? null : monthly * 10);
      if (monthly === null || Number.isNaN(monthly) || annual === null || Number.isNaN(annual)) {
        local[`price.${c}`] = `Enter valid ${c} amounts`;
        continue;
      }
      priceList.push({ currency: c, monthly, annual });
    }
    const limitValue = limit.trim() ? Number(limit.replace(/,/g, '')) : null;
    if (limitValue !== null && !(Number.isInteger(limitValue) && limitValue > 0)) {
      local.monthlyTransactionLimit = 'Enter a whole number, or leave blank for unlimited';
    }
    setErrors(local);
    setFormError(null);
    if (Object.keys(local).length) return;

    setBusy(true);
    const body: PlanInput = {
      name,
      features: textToFeatures(features),
      monthlyTransactionLimit: limitValue,
      prices: priceList,
      active,
    };
    const res = plan
      ? await run<PlanView>('PUT', `/admin/plans/${plan.id}`, body)
      : await run<PlanView>('POST', '/admin/plans', body);
    setBusy(false);
    if (res.ok) return onSaved(res.data);
    if (res.error.code === 'VALIDATION_FAILED') setErrors(fieldErrors(res.error));
    else setFormError(res.error.message);
  }

  const priceErrors = BILLING_CURRENCIES.map((c) => errors[`price.${c}`]).filter(Boolean);

  return (
    <Modal
      title={plan ? `Edit ${plan.name} Plan` : 'Add Custom Plan'}
      subtitle={
        plan
          ? 'Price changes apply to new subscriptions; existing ones keep their price.'
          : 'Custom plans are not shown in onboarding. Assign them with Add Subscription.'
      }
      onClose={onClose}
      dismissible={!busy}
      wide
    >
      <form onSubmit={(e) => void submit(e)} noValidate>
        <ModalBody>
          <TextField
            label="Plan Name *"
            placeholder="e.g. Enterprise Acme"
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
          />
          <div>
            <div className="price-table" role="group" aria-label="Prices by currency">
              <span className="ph">Currency</span>
              <span className="ph">Monthly</span>
              <span className="ph">Annual</span>
              {BILLING_CURRENCIES.map((c) => (
                <PriceRow key={c} currency={c} value={prices[c]} invalid={!!errors[`price.${c}`]} onChange={setPrice} />
              ))}
            </div>
            <div className={priceErrors.length ? 'field-err' : 'field-hint'}>
              {priceErrors[0] ??
                'Leave a currency blank to not offer the plan there. Annual defaults to 10 × monthly.'}
            </div>
          </div>
          <TextAreaField
            label="Features (one per line)"
            hint='Start a line with "-" for a feature the plan does not include.'
            rows={6}
            value={features}
            onChange={(e) => setFeatures(e.target.value)}
            error={errors.features}
          />
          <TextField
            label="Transactions per month"
            hint="Shown on the plan. Leave blank for unlimited."
            inputMode="numeric"
            placeholder="Unlimited"
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
            error={errors.monthlyTransactionLimit}
          />
          <div className="switch-row">
            <span>
              Active
              <span className="td-sub">
                {' '}
                · inactive plans can&apos;t be chosen for new subscriptions
              </span>
            </span>
            <Toggle checked={active} onChange={setActive} label="Plan active" />
          </div>
          {formError && <Alert tone="err">{formError}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {plan ? 'Save Plan' : 'Create Plan'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function PriceRow({
  currency,
  value,
  invalid,
  onChange,
}: {
  currency: Currency;
  value: { monthly: string; annual: string };
  invalid: boolean;
  onChange: (c: Currency, key: 'monthly' | 'annual', v: string) => void;
}) {
  return (
    <>
      <span className="pc">{currency}</span>
      <input
        aria-label={`${currency} monthly price`}
        inputMode="decimal"
        value={value.monthly}
        aria-invalid={invalid}
        onChange={(e) => onChange(currency, 'monthly', e.target.value)}
      />
      <input
        aria-label={`${currency} annual price`}
        inputMode="decimal"
        placeholder={value.monthly ? 'monthly × 10' : ''}
        value={value.annual}
        aria-invalid={invalid}
        onChange={(e) => onChange(currency, 'annual', e.target.value)}
      />
    </>
  );
}

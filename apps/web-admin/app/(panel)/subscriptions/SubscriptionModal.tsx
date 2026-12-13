'use client';
import { useState, type FormEvent } from 'react';
import {
  BILLING_CYCLES,
  BILLING_CYCLE_LABELS,
  COUNTRY_CURRENCY,
  formatPrice,
  type BillableMerchant,
  type BillingCycle,
  type CreateSubscription,
  type Currency,
  type PlanView,
  type SubscriptionStatus,
  type SubscriptionView,
  type UpdateSubscription,
} from '@payvo/schemas';
import { Alert, Button, Modal, ModalBody, SelectField, TextField } from '@payvo/ui';
import { fieldErrors } from '@payvo/ui/auth';
import { todayIso } from '@/lib/billing-format';
import { useApiAction } from '@/lib/use-api-action';

/**
 * "Add Subscription" / "Edit Subscription" (docs/03 §1): merchant, plan, cycle, start date,
 * status. Plan and cycle changes apply from the next invoice; the start date is fixed once the
 * first invoice is issued.
 */
export function SubscriptionModal({
  subscription: sub,
  plans,
  billable,
  onClose,
  onSaved,
}: {
  subscription: SubscriptionView | null;
  plans: PlanView[];
  billable: BillableMerchant[];
  onClose: () => void;
  onSaved: (s: SubscriptionView) => void;
}) {
  const run = useApiAction();
  const [merchantId, setMerchantId] = useState(sub?.merchant.id ?? '');
  const [planId, setPlanId] = useState(sub?.plan.id ?? '');
  const [cycle, setCycle] = useState<BillingCycle>(sub?.cycle ?? 'monthly');
  const [startDate, setStartDate] = useState(sub?.startDate.slice(0, 10) ?? todayIso());
  const [status, setStatus] = useState<SubscriptionStatus>(sub?.status ?? 'active');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const currency: Currency | undefined =
    sub?.currency ?? billable.find((m) => m.id === merchantId)?.currency;
  // Active plans priced in the merchant's currency (plus the current one, even if inactive).
  const choices = plans.filter(
    (p) => (p.active || p.id === sub?.plan.id) && currency && p.prices[currency],
  );
  const invoiced = !!sub?.currentPeriodStart;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    const res = sub
      ? await run<SubscriptionView>('PATCH', `/admin/subscriptions/${sub.id}`, changes())
      : await run<SubscriptionView>('POST', '/admin/subscriptions', {
          merchantId,
          planId,
          cycle,
          startDate,
        } satisfies CreateSubscription);
    setBusy(false);
    if (res.ok) return onSaved(res.data);
    if (res.error.code === 'VALIDATION_FAILED') setErrors(fieldErrors(res.error));
    else setFormError(res.error.message);
  }

  /** Only what changed. Past Due is set by billing; choosing Active clears it. */
  function changes(): UpdateSubscription {
    const body: UpdateSubscription = {};
    if (planId !== sub!.plan.id) body.planId = planId;
    if (cycle !== sub!.cycle) body.cycle = cycle;
    if (!invoiced && startDate !== sub!.startDate.slice(0, 10)) body.startDate = startDate;
    if (status !== sub!.status && status !== 'past_due') body.status = status;
    return body;
  }

  const price = (p: PlanView) => {
    const amounts = currency && p.prices[currency];
    return amounts ? ` · ${formatPrice(cycle === 'annual' ? amounts.annual : amounts.monthly, currency)}` : '';
  };

  return (
    <Modal
      title={sub ? 'Edit Subscription' : 'Add Subscription'}
      subtitle={
        sub
          ? `${sub.merchant.legalName} · billed in ${sub.currency}`
          : 'The first invoice is issued and emailed on the start date.'
      }
      onClose={onClose}
      dismissible={!busy}
    >
      <form onSubmit={(e) => void submit(e)} noValidate>
        <ModalBody>
          {!sub && (
            <SelectField
              label="Merchant *"
              value={merchantId}
              onChange={(e) => {
                setMerchantId(e.target.value);
                setPlanId('');
              }}
              error={errors.merchantId}
              hint={billable.length ? undefined : 'Every approved merchant already has a subscription.'}
            >
              <option value="">Select merchant</option>
              {billable.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.legalName} ({COUNTRY_CURRENCY[m.country]})
                </option>
              ))}
            </SelectField>
          )}
          <SelectField
            label="Plan *"
            value={planId}
            onChange={(e) => setPlanId(e.target.value)}
            error={errors.planId}
            disabled={!currency}
            hint={
              currency && !choices.length
                ? `No active plan has a ${currency} price. Add one in Edit Plan.`
                : sub && planId !== sub.plan.id
                  ? 'Applies from the next invoice.'
                  : undefined
            }
          >
            <option value="">Select plan</option>
            {choices.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {price(p)}
              </option>
            ))}
          </SelectField>
          <div className="field-row">
            <SelectField
              label="Billing Cycle *"
              value={cycle}
              onChange={(e) => setCycle(e.target.value as BillingCycle)}
              error={errors.cycle}
            >
              {BILLING_CYCLES.map((c) => (
                <option key={c} value={c}>
                  {BILLING_CYCLE_LABELS[c]}
                </option>
              ))}
            </SelectField>
            <TextField
              label="Start Date *"
              type="date"
              min={invoiced ? undefined : todayIso()}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              disabled={invoiced}
              error={errors.startDate}
            />
          </div>
          {sub && (
            <SelectField
              label="Status"
              value={status}
              onChange={(e) => setStatus(e.target.value as SubscriptionStatus)}
              hint={
                status === 'canceled' && sub.status !== 'canceled'
                  ? 'Billing stops now. Open invoices stay open until paid or voided.'
                  : sub.status === 'past_due' && status === 'active'
                    ? 'Clears Past Due. The overdue invoice stays open.'
                    : undefined
              }
            >
              {sub.status === 'past_due' && <option value="past_due">Past Due</option>}
              <option value="active">{sub.status === 'past_due' ? 'Active (clear Past Due)' : 'Active'}</option>
              <option value="canceled">Canceled</option>
            </SelectField>
          )}
          {formError && <Alert tone="err">{formError}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} disabled={!sub && (!merchantId || !planId)}>
            {sub ? 'Save Changes' : 'Add Subscription'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

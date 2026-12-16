'use client';
import { useState, type FormEvent } from 'react';
import {
  COUNTRY_FLAGS,
  COUNTRY_NAMES,
  CURRENCIES,
  PAYMENT_METHODS,
  PAYMENT_METHOD_INFO,
  RISK_ACTIONS,
  RISK_ACTION_LABELS,
  RISK_CONDITION_LABELS,
  type Country,
  type Currency,
  type PaymentMethod,
  type RiskAction,
  type RiskCondition,
  type RiskConditionType,
  type RiskRuleInput,
  type RiskRuleView,
} from '@payvo/schemas';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { CheckboxGroup } from '../components/CheckboxGroup';
import { SelectField, TextField } from '../components/Field';
import { Modal, ModalBody } from '../components/Modal';
import { fieldErrors } from '../auth/api';
import { useApiAction } from './use-api-action';
import { parseAmount, toInput } from '../components/format';

const TYPES = Object.keys(RISK_CONDITION_LABELS) as RiskConditionType[];
const COUNTRIES = Object.keys(COUNTRY_NAMES) as Country[];

/** A condition as typed into the form (numbers as text until saved). */
interface Draft {
  type: RiskConditionType;
  currency: Currency;
  amount: string;
  countries: Country[];
  methods: PaymentMethod[];
  domains: string;
  count: string;
  minutes: string;
}

const blank = (type: RiskConditionType): Draft => ({
  type,
  currency: 'SGD',
  amount: '',
  countries: [],
  methods: [],
  domains: '',
  count: '5',
  minutes: '10',
});

function toDraft(c: RiskCondition): Draft {
  const d = blank(c.type);
  switch (c.type) {
    case 'amount_at_least':
      return { ...d, currency: c.currency, amount: toInput(c.amount, c.currency) };
    case 'country_in':
      return { ...d, countries: c.countries };
    case 'method_in':
      return { ...d, methods: c.methods };
    case 'email_domain_in':
      return { ...d, domains: c.domains.join(', ') };
    case 'velocity':
      return { ...d, count: String(c.count), minutes: String(c.minutes) };
    case 'new_customer':
      return d;
  }
}

/** Draft -> condition; amounts that don't parse are sent as NaN for the server to reject. */
function toCondition(d: Draft): RiskCondition {
  switch (d.type) {
    case 'amount_at_least':
      return { type: d.type, currency: d.currency, amount: parseAmount(d.amount, d.currency) ?? Number.NaN };
    case 'country_in':
      return { type: d.type, countries: d.countries };
    case 'method_in':
      return { type: d.type, methods: d.methods };
    case 'email_domain_in':
      return { type: d.type, domains: d.domains.split(/[\s,]+/).filter(Boolean) };
    case 'velocity':
      return { type: d.type, count: Number(d.count), minutes: Number(d.minutes) };
    case 'new_customer':
      return { type: d.type };
  }
}

/** Add or edit a rule: name, action, score and up to six conditions (each type once). */
export function RuleModal({
  endpoint,
  rule,
  onClose,
  onDone,
}: {
  endpoint: string;
  rule: RiskRuleView | null;
  onClose: () => void;
  onDone: (name: string) => void;
}) {
  const run = useApiAction();
  const [name, setName] = useState(rule?.name ?? '');
  const [action, setAction] = useState<RiskAction>(rule?.action ?? 'review');
  const [score, setScore] = useState(String(rule?.score ?? 50));
  const [drafts, setDrafts] = useState<Draft[]>(rule ? rule.conditions.map(toDraft) : [blank('amount_at_least')]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const unused = TYPES.filter((t) => !drafts.some((d) => d.type === t));
  const update = (i: number, change: Partial<Draft>) =>
    setDrafts((ds) => ds.map((d, j) => (j === i ? { ...d, ...change } : d)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    const body: RiskRuleInput = {
      name,
      action,
      score: Number(score),
      conditions: drafts.map(toCondition),
      active: rule?.active ?? true,
    };
    const res = rule
      ? await run('PUT', `${endpoint}/${rule.id}`, body)
      : await run('POST', endpoint, body);
    setBusy(false);
    if (res.ok) return onDone(name.trim());
    if (res.error.code === 'VALIDATION_FAILED') setErrors(fieldErrors(res.error));
    else setFormError(res.error.message);
  }

  /** First server error for a condition row (paths look like conditions.2.amount). */
  const rowError = (i: number) =>
    Object.entries(errors).find(([path]) => path === `conditions.${i}` || path.startsWith(`conditions.${i}.`))?.[1];

  return (
    <Modal
      title={rule ? `Edit “${rule.name}”` : 'Add Risk Rule'}
      subtitle="The rule matches a new payment when all its conditions match."
      onClose={onClose}
      dismissible={!busy}
      wide
    >
      <form onSubmit={(e) => void submit(e)} noValidate>
        <ModalBody>
          <TextField
            label="Name *"
            placeholder="e.g. High value from a new customer"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
          />
          <div className="field-row">
            <SelectField label="When it matches *" value={action} onChange={(e) => setAction(e.target.value as RiskAction)}>
              {RISK_ACTIONS.map((a) => (
                <option key={a} value={a}>
                  {RISK_ACTION_LABELS[a]}
                </option>
              ))}
            </SelectField>
            <TextField
              label="Risk score *"
              type="number"
              min={1}
              max={100}
              value={score}
              onChange={(e) => setScore(e.target.value)}
              error={errors.score}
              hint="1–100, added up across matching rules (70+ shows as high risk)"
            />
          </div>

          <h3 className="legend">Conditions</h3>
          {drafts.map((d, i) => (
            <div key={d.type} className="cond-row">
              <SelectField
                label={`Condition ${i + 1}`}
                value={d.type}
                onChange={(e) => {
                  const type = e.target.value as RiskConditionType;
                  setDrafts((ds) => ds.map((x, j) => (j === i ? blank(type) : x)));
                }}
              >
                {[d.type, ...unused].map((t) => (
                  <option key={t} value={t}>
                    {RISK_CONDITION_LABELS[t]}
                  </option>
                ))}
              </SelectField>
              <ConditionInputs draft={d} onChange={(c) => update(i, c)} error={rowError(i)} />
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Remove condition ${i + 1}`}
                disabled={drafts.length === 1}
                onClick={() => setDrafts((ds) => ds.filter((_, j) => j !== i))}
                style={{ marginTop: 22 }}
              >
                ✕
              </Button>
            </div>
          ))}
          {unused.length > 0 && drafts.length < 6 && (
            <Button variant="default" size="sm" onClick={() => setDrafts((ds) => [...ds, blank(unused[0]!)])}>
              + Add condition
            </Button>
          )}
          {errors.conditions && <Alert tone="err">{errors.conditions}</Alert>}
          {formError && <Alert tone="err">{formError}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {rule ? 'Save Rule' : 'Add Rule'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ConditionInputs({
  draft: d,
  onChange,
  error,
}: {
  draft: Draft;
  onChange: (change: Partial<Draft>) => void;
  error?: string;
}) {
  switch (d.type) {
    case 'amount_at_least':
      return (
        <div className="field-row" style={{ gridTemplateColumns: '110px 1fr', marginBottom: 0 }}>
          <SelectField label="Currency" value={d.currency} onChange={(e) => onChange({ currency: e.target.value as Currency })}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </SelectField>
          <TextField label="Amount" inputMode="decimal" placeholder="5000" value={d.amount} onChange={(e) => onChange({ amount: e.target.value })} error={error} />
        </div>
      );
    case 'country_in':
      return (
        <CheckboxGroup
          legend="Countries"
          options={COUNTRIES.map((c) => ({ value: c, label: `${COUNTRY_FLAGS[c]} ${c}` }))}
          value={d.countries}
          onChange={(countries) => onChange({ countries })}
          error={error}
        />
      );
    case 'method_in':
      return (
        <CheckboxGroup
          legend="Methods"
          options={PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_INFO[m].label }))}
          value={d.methods}
          onChange={(methods) => onChange({ methods })}
          error={error}
        />
      );
    case 'email_domain_in':
      return (
        <TextField
          label="Domains"
          placeholder="mailinator.com, guerrillamail.com"
          value={d.domains}
          onChange={(e) => onChange({ domains: e.target.value })}
          error={error}
          hint="Separate with commas"
        />
      );
    case 'velocity':
      return (
        <div className="field-row" style={{ marginBottom: 0 }}>
          <TextField label="Payments" type="number" min={2} max={100} value={d.count} onChange={(e) => onChange({ count: e.target.value })} error={error} />
          <TextField label="Within (minutes)" type="number" min={1} max={1440} value={d.minutes} onChange={(e) => onChange({ minutes: e.target.value })} />
        </div>
      );
    case 'new_customer':
      return <p className="td-sub" style={{ marginTop: 26 }}>No earlier successful payment from this email at this merchant.</p>;
  }
}

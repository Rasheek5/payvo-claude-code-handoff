'use client';
import { useState, type FormEvent } from 'react';
import { PAYOUT_ADAPTERS, PAYOUT_ADAPTER_INFO, type Currency, type PaymentMode, type PayoutAdapterId, type PayoutProviderCreate, type PayoutProviderView } from '@payvo/schemas';
import { Alert, Button, CheckboxGroup, Modal, ModalBody, PasswordField, SelectField, TextField } from '@payvo/ui';
import { fieldErrors } from '@payvo/ui/auth';
import { useApiAction } from '@/lib/use-api-action';

/** Adds a payout provider. Secret fields are encrypted before they're stored and can't be viewed again. */
export function AddPayoutProviderModal({ onClose, onSaved }: { onClose: () => void; onSaved: (name: string) => void }) {
  const run = useApiAction();
  const [adapter, setAdapter] = useState<PayoutAdapterId>('razorpayx');
  const info = PAYOUT_ADAPTER_INFO[adapter];
  const [name, setName] = useState(info.name);
  const [mode, setMode] = useState<PaymentMode>('test');
  const [currencies, setCurrencies] = useState<Currency[]>([...info.currencies]);
  const [credentials, setCredentials] = useState<Record<string, string>>({});
  const [webhookSecret, setWebhookSecret] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function chooseAdapter(next: PayoutAdapterId) {
    const nextInfo = PAYOUT_ADAPTER_INFO[next];
    setAdapter(next);
    setName(nextInfo.name);
    setCurrencies([...nextInfo.currencies]);
    setCredentials({});
    if (nextInfo.testOnly) setMode('test');
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    const body: PayoutProviderCreate = { name, adapter, mode, currencies, credentials, webhookSecret };
    const res = await run<PayoutProviderView>('POST', '/admin/payout-providers', body);
    setBusy(false);
    if (res.ok) {
      onSaved(res.data.name);
      onClose();
    } else if (res.error.issues?.length) setErrors(fieldErrors(res.error));
    else setFormError(res.error.message);
  }

  return (
    <Modal title="Add payout provider" subtitle="Secrets are encrypted before they're stored and can't be viewed again." onClose={onClose} dismissible={!busy} wide>
      <form onSubmit={(e) => void submit(e)} noValidate autoComplete="off">
        <ModalBody>
          <div className="field-row">
            <SelectField label="Provider" value={adapter} onChange={(e) => chooseAdapter(e.target.value as PayoutAdapterId)}>
              {PAYOUT_ADAPTERS.map((a) => (
                <option key={a} value={a}>
                  {PAYOUT_ADAPTER_INFO[a].name}
                </option>
              ))}
            </SelectField>
            <TextField label="Name *" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} error={errors.name} />
          </div>
          <div className="modal-note">{info.note}</div>
          <fieldset className="field fieldset">
            <legend className="legend">Pays settlements in</legend>
            <div className="choice-row">
              {(['test', 'live'] as const).map((m) => (
                <label key={m} className="choice">
                  <input type="radio" name="payout-mode" value={m} checked={mode === m} disabled={m === 'live' && info.testOnly} onChange={() => setMode(m)} />
                  {m === 'live' ? 'Live mode' : 'Test mode (provider sandbox)'}
                </label>
              ))}
            </div>
            {errors.mode && <div className="field-err">{errors.mode}</div>}
          </fieldset>
          <CheckboxGroup legend="Currencies" options={info.currencies.map((c) => ({ value: c, label: c }))} value={currencies} onChange={setCurrencies} error={errors.currencies} />
          {info.fields.map((f) =>
            f.secret ? (
              <PasswordField
                key={f.key}
                label={`${f.label} *`}
                autoComplete="new-password"
                value={credentials[f.key] ?? ''}
                onChange={(e) => setCredentials({ ...credentials, [f.key]: e.target.value })}
                error={errors[`credentials.${f.key}`]}
              />
            ) : (
              <TextField
                key={f.key}
                label={`${f.label} *`}
                className="mono-input"
                spellCheck={false}
                placeholder={f.placeholder}
                value={credentials[f.key] ?? ''}
                onChange={(e) => setCredentials({ ...credentials, [f.key]: e.target.value })}
                error={errors[`credentials.${f.key}`]}
              />
            ),
          )}
          {info.webhooks && (
            <PasswordField
              label="Webhook signing secret"
              hint="Set the same secret on the provider's webhook. Without it, payouts are confirmed by background checks only."
              autoComplete="new-password"
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
              error={errors.webhookSecret}
            />
          )}
          {formError && <Alert tone="err">{formError}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Add provider
          </Button>
        </div>
      </form>
    </Modal>
  );
}

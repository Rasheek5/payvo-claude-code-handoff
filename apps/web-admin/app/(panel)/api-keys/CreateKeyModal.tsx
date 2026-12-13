'use client';
import { useState, type FormEvent } from 'react';
import {
  API_KEY_EXPIRY_DAYS,
  API_KEY_SCOPES,
  API_KEY_SCOPE_LABELS,
  apiKeyTypeSchema,
  type ApiKeyCreate,
  type ApiKeyCreated,
  type ApiKeyScope,
  type ApiKeyType,
} from '@payvo/schemas';
import { Alert, Button, Modal, ModalBody, SelectField, TextField } from '@payvo/ui';
import { fieldErrors } from '@payvo/ui/auth';
import { useApiAction } from '@/lib/use-api-action';

const TYPE_LABELS: Record<ApiKeyType, string> = { live: 'Live', test: 'Test', sandbox: 'Sandbox' };
const NEVER = 'never';

export function CreateKeyModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (created: ApiKeyCreated) => void;
}) {
  const run = useApiAction();
  const [label, setLabel] = useState('');
  const [type, setType] = useState<ApiKeyType>('test');
  const [scopes, setScopes] = useState<ApiKeyScope[]>(['payments:read']);
  const [expiry, setExpiry] = useState<string>('90');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toggleScope = (s: ApiKeyScope) =>
    setScopes((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    const body: ApiKeyCreate = {
      label,
      type,
      scopes,
      expiresInDays: expiry === NEVER ? null : (Number(expiry) as 30 | 90 | 365),
    };
    const res = await run<ApiKeyCreated>('POST', '/admin/api-keys', body);
    setBusy(false);
    if (res.ok) return onCreated(res.data);
    if (res.error.code === 'VALIDATION_FAILED') setErrors(fieldErrors(res.error));
    else setFormError(res.error.message);
  }

  return (
    <Modal title="Create API key" onClose={onClose} dismissible={!busy} wide>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <ModalBody>
          <TextField
            label="Label"
            placeholder="e.g. Reconciliation job"
            maxLength={80}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            error={errors.label}
          />

          <fieldset className="field fieldset">
            <legend className="legend">Environment</legend>
            <div className="choice-row">
              {apiKeyTypeSchema.options.map((t) => (
                <label key={t} className="choice">
                  <input
                    type="radio"
                    name="type"
                    value={t}
                    checked={type === t}
                    onChange={() => setType(t)}
                  />
                  {TYPE_LABELS[t]}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset
            className="field fieldset"
            aria-describedby={errors.scopes ? 'scopes-err' : undefined}
          >
            <legend className="legend">Scopes</legend>
            <div className="check-grid">
              {API_KEY_SCOPES.map((s) => (
                <label key={s} className="check">
                  <input
                    type="checkbox"
                    checked={scopes.includes(s)}
                    onChange={() => toggleScope(s)}
                  />
                  <span>
                    {API_KEY_SCOPE_LABELS[s]}
                    <code>{s}</code>
                  </span>
                </label>
              ))}
            </div>
            {errors.scopes && (
              <div className="field-err" id="scopes-err" role="alert">
                {errors.scopes}
              </div>
            )}
          </fieldset>

          <SelectField
            label="Expires"
            value={expiry}
            onChange={(e) => setExpiry(e.target.value)}
            error={errors.expiresInDays}
          >
            {API_KEY_EXPIRY_DAYS.map((d) => (
              <option key={d} value={d}>
                In {d} days
              </option>
            ))}
            <option value={NEVER}>Never</option>
          </SelectField>

          {type === 'live' && (
            <div className="modal-note">
              <strong>Live key.</strong> It can move real money within its scopes. Grant only what
              the integration needs.
            </div>
          )}
          {formError && <Alert tone="err">{formError}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Create key
          </Button>
        </div>
      </form>
    </Modal>
  );
}

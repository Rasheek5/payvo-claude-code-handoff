'use client';
import { useState, type FormEvent } from 'react';
import {
  VENDOR_ADAPTER_INFO,
  credentialTypeSchema,
  type CredentialType,
  type VendorDetail,
} from '@payvo/schemas';
import { Alert, Button, Modal, ModalBody, PasswordField, TextField } from '@payvo/ui';
import { fieldErrors } from '@payvo/ui/auth';
import { useApiAction } from '@/lib/use-api-action';

const TYPE_LABEL: Record<CredentialType, string> = {
  live: 'Live',
  test: 'Test',
  sandbox: 'Sandbox',
};

export function AddCredentialModal({
  vendor,
  onClose,
  onSaved,
}: {
  vendor: VendorDetail;
  onClose: () => void;
  onSaved: () => void;
}) {
  const run = useApiAction();
  const info = VENDOR_ADAPTER_INFO[vendor.adapter];
  const [label, setLabel] = useState('');
  const [type, setType] = useState<CredentialType>('test');
  const [keyId, setKeyId] = useState('');
  const [secret, setSecret] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    const res = await run('POST', `/admin/vendors/${vendor.id}/credentials`, {
      label,
      type,
      keyId,
      secret,
      webhookSecret,
    });
    setBusy(false);
    if (res.ok) {
      onSaved();
      onClose();
    } else if (res.error.issues?.length) setErrors(fieldErrors(res.error));
    else setFormError(res.error.message);
  }

  return (
    <Modal
      title={`Add ${info.name} credential`}
      subtitle="Secrets are encrypted before they're stored and can't be viewed again."
      onClose={onClose}
      dismissible={!busy}
    >
      <form onSubmit={(e) => void submit(e)} noValidate autoComplete="off">
        <ModalBody>
          <TextField
            label="Label"
            placeholder="e.g. Production"
            maxLength={80}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            error={errors.label}
          />
          <fieldset className="field fieldset">
            <legend className="legend">Environment</legend>
            <div className="choice-row">
              {credentialTypeSchema.options.map((t) => (
                <label key={t} className="choice">
                  <input
                    type="radio"
                    name="cred-type"
                    value={t}
                    checked={type === t}
                    // The built-in test processor never takes live credentials.
                    disabled={t === 'live' && info.testOnly}
                    onChange={() => setType(t)}
                  />
                  {TYPE_LABEL[t]}
                </label>
              ))}
            </div>
          </fieldset>
          <TextField
            label={info.keyIdLabel}
            className="mono-input"
            spellCheck={false}
            value={keyId}
            onChange={(e) => setKeyId(e.target.value)}
            error={errors.keyId}
          />
          <PasswordField
            label={info.secretLabel}
            autoComplete="new-password"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            error={errors.secret}
          />
          <PasswordField
            label="Webhook signing secret (optional)"
            autoComplete="new-password"
            value={webhookSecret}
            onChange={(e) => setWebhookSecret(e.target.value)}
            error={errors.webhookSecret}
          />
          {formError && <Alert tone="err">{formError}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Save credential
          </Button>
        </div>
      </form>
    </Modal>
  );
}

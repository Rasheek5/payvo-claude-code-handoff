'use client';
import { useState, type FormEvent } from 'react';
import type {
  MerchantApiKeyCreated,
  MerchantApiKeyView,
  MerchantDetail,
  PaymentMode,
} from '@payvo/schemas';
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  Modal,
  ModalBody,
  SelectField,
  TextField,
  formatDate,
  formatRelative,
} from '@payvo/ui';
import { fieldErrors } from '@payvo/ui/auth';
import { SecretModal } from '@/components/SecretModal';
import type { AccountOption } from '../MerchantDetailView';
import { useApiAction } from '@/lib/use-api-action';

type Dialog =
  | { kind: 'create' }
  | { kind: 'secret'; created: MerchantApiKeyCreated }
  | { kind: 'revoke'; key: MerchantApiKeyView }
  | null;

/** Merchant secret keys for the /v1 API (prototype merchant detail → API Keys). Issued by staff until merchants self-serve. */
export function ApiKeysTab({
  merchant,
  keys,
  accounts,
  editable,
  notify,
}: {
  merchant: MerchantDetail;
  keys: MerchantApiKeyView[];
  accounts: AccountOption[];
  editable: boolean;
  notify: (msg: string) => void;
}) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const run = useApiAction();
  const close = (kind: NonNullable<Dialog>['kind']) => () =>
    setDialog((d) => (d?.kind === kind ? null : d));

  return (
    <>
      <Card
        title="API Keys"
        subtitle="Secret keys for POST /v1/payments. Test keys route to vendors' test credentials; live keys need an approved merchant."
        actions={
          editable && (
            <Button size="sm" variant="default" onClick={() => setDialog({ kind: 'create' })}>
              + Generate Key
            </Button>
          )
        }
      >
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Key</th>
                <th>Environment</th>
                <th>Account</th>
                <th>Status</th>
                <th>Created</th>
                <th>Last Used</th>
                {editable && <th aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.id}>
                  <td>
                    <div className="td-bold">{k.label}</div>
                    <span className={`mpill${k.mode === 'live' ? '' : ' mpill-gray'}`}>
                      {k.maskedKey}
                    </span>
                  </td>
                  <td>{k.mode === 'live' ? 'Live' : 'Test'}</td>
                  <td>{k.account.name}</td>
                  <td>
                    <span className={`badge ${k.status === 'active' ? 'b-green' : 'b-red'}`}>
                      {k.status === 'active' ? 'Active' : 'Revoked'}
                    </span>
                  </td>
                  <td className="td-mono">
                    {formatDate(k.createdAt)}
                    <div className="td-sub">{k.createdBy ?? ''}</div>
                  </td>
                  <td className="td-mono">
                    {k.lastUsedAt ? formatRelative(k.lastUsedAt) : 'Never'}
                  </td>
                  {editable && (
                    <td className="td-actions">
                      {k.status === 'active' && (
                        <Button
                          size="sm"
                          variant="danger-soft"
                          onClick={() => setDialog({ kind: 'revoke', key: k })}
                        >
                          Revoke
                        </Button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {keys.length === 0 && (
                <tr>
                  <td colSpan={editable ? 7 : 6} className="tbl-empty">
                    No keys yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {dialog?.kind === 'create' && (
        <GenerateKeyModal
          merchant={merchant}
          accounts={accounts}
          onClose={close('create')}
          onCreated={(created) => setDialog({ kind: 'secret', created })}
        />
      )}
      {dialog?.kind === 'secret' && (
        <SecretModal
          title="API key created"
          subtitle={`${merchant.legalName} · ${dialog.created.key.account.name} · ${dialog.created.key.label}`}
          secret={dialog.created.secret}
          note="Send it to the merchant over a secure channel. It goes in the Authorization header: Bearer <key>."
          onClose={close('secret')}
        />
      )}
      {dialog?.kind === 'revoke' && (
        <ConfirmDialog
          title="Revoke API key?"
          confirmLabel="Revoke key"
          onClose={close('revoke')}
          onConfirm={async () => {
            const res = await run(
              'DELETE',
              `/admin/merchants/${merchant.id}/api-keys/${dialog.key.id}`,
            );
            if (!res.ok) return res.error.message;
            notify('Key revoked');
          }}
        >
          {merchant.legalName}&apos;s requests using <strong>{dialog.key.label}</strong> (
          <code className="mono">{dialog.key.maskedKey}</code>) will be rejected immediately. This
          can&apos;t be undone.
        </ConfirmDialog>
      )}
    </>
  );
}

function GenerateKeyModal({
  merchant,
  accounts,
  onClose,
  onCreated,
}: {
  merchant: MerchantDetail;
  accounts: AccountOption[];
  onClose: () => void;
  onCreated: (c: MerchantApiKeyCreated) => void;
}) {
  const run = useApiAction();
  const [label, setLabel] = useState('');
  const [mode, setMode] = useState<PaymentMode>('test');
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const liveAllowed = merchant.status === 'APPROVED';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    const res = await run<MerchantApiKeyCreated>(
      'POST',
      `/admin/merchants/${merchant.id}/api-keys`,
      { label, mode, accountId },
    );
    setBusy(false);
    if (res.ok) return onCreated(res.data);
    if (res.error.code === 'VALIDATION_FAILED') setErrors(fieldErrors(res.error));
    else setFormError(res.error.message);
  }

  return (
    <Modal
      title="Generate API key"
      subtitle={merchant.legalName}
      onClose={onClose}
      dismissible={!busy}
    >
      <form onSubmit={(e) => void submit(e)} noValidate>
        <ModalBody>
          <TextField
            label="Label"
            placeholder="e.g. Production server"
            maxLength={80}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            error={errors.label}
          />
          {accounts.length > 1 && (
            <SelectField
              label="Account"
              hint="The key creates and sees payments for this account only."
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              error={errors.accountId}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </SelectField>
          )}
          <fieldset className="field fieldset">
            <legend className="legend">Environment</legend>
            <div className="choice-row">
              <label className="choice">
                <input
                  type="radio"
                  name="mode"
                  checked={mode === 'test'}
                  onChange={() => setMode('test')}
                />
                Test
              </label>
              <label className="choice">
                <input
                  type="radio"
                  name="mode"
                  checked={mode === 'live'}
                  onChange={() => setMode('live')}
                  disabled={!liveAllowed}
                />
                Live
              </label>
            </div>
          </fieldset>
          {!liveAllowed && (
            <div className="modal-note">
              Live keys become available once the merchant is approved.
            </div>
          )}
          {mode === 'live' && (
            <div className="modal-note">
              <strong>Live key.</strong> It can create real payments for {merchant.legalName}.
            </div>
          )}
          {formError && <Alert tone="err">{formError}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Generate key
          </Button>
        </div>
      </form>
    </Modal>
  );
}

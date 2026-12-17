'use client';
import { useState, type FormEvent } from 'react';
import {
  MERCHANT_KEY_RESOURCE_LABELS,
  MERCHANT_KEY_RESOURCES,
  MERCHANT_KEY_SCOPES,
  type MerchantAccountOption,
  type MerchantApiKeyCreated,
  type MerchantApiKeyView,
  type MerchantKeyScope,
  type PaymentMode,
} from '@payvo/schemas';
import { fieldErrors } from '../auth/api';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { SelectField, TextAreaField, TextField } from '../components/Field';
import { formatDate, formatRelative } from '../components/format';
import { useToast } from '../components/hooks';
import { Modal, ModalBody } from '../components/Modal';
import { Card } from '../components/Page';
import { Toast } from '../components/Toast';
import type { Audience } from './audience';
import { SecretModal } from './SecretModal';
import { useApiAction } from './use-api-action';

type Dialog =
  | { kind: 'create' }
  | { kind: 'secret'; created: MerchantApiKeyCreated }
  | { kind: 'revoke'; key: MerchantApiKeyView }
  | null;

/** Wording that differs between staff issuing keys for a merchant and the merchant's own team. */
const COPY = {
  admin: {
    subtitle: "Secret keys for POST /v1/payments. Test keys route to vendors' test credentials; live keys need an approved merchant.",
    secretNote: 'Send it to the merchant over a secure channel. It goes in the Authorization header: Bearer <key>.',
    revoked: (owner: string) => `${owner}'s requests using`,
    live: (owner: string) => `It can create real payments for ${owner}.`,
  },
  merchant: {
    subtitle: 'Secret keys for the Payvo API. Test keys never move money; live keys take real payments.',
    secretNote: 'Keep it on your server, never in a browser or app. It goes in the Authorization header: Bearer <key>.',
    revoked: () => 'Requests using',
    live: () => 'It can take real payments from your customers.',
  },
} as const;

/**
 * A merchant's secret keys for the /v1 API. Staff see it on the merchant's page; the merchant's
 * team on API Keys. `endpoint` is the keys collection, e.g. /merchant/api-keys.
 */
export function MerchantKeysCard({
  audience,
  endpoint,
  owner,
  keys,
  accounts,
  liveAllowed,
  editable,
  notify,
}: {
  audience: Audience;
  endpoint: string;
  /** The merchant's name, used in staff-facing wording. */
  owner: string;
  keys: MerchantApiKeyView[];
  accounts: MerchantAccountOption[];
  liveAllowed: boolean;
  editable: boolean;
  /** Where to show outcomes; without it the card shows its own toast. */
  notify?: (msg: string) => void;
}) {
  const [toast, showToast] = useToast();
  const say = notify ?? showToast;
  const copy = COPY[audience];
  const [dialog, setDialog] = useState<Dialog>(null);
  const run = useApiAction();
  const close = (kind: NonNullable<Dialog>['kind']) => () =>
    setDialog((d) => (d?.kind === kind ? null : d));

  return (
    <>
      <Card
        title="API Keys"
        subtitle={copy.subtitle}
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
                <th>Access</th>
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
                    {k.scopes.length === MERCHANT_KEY_SCOPES.length ? 'Full access' : 'Restricted'}
                    <div className="td-sub" title={k.scopes.join(', ')}>
                      {k.scopes.length === MERCHANT_KEY_SCOPES.length ? 'All resources' : scopeSummary(k.scopes)}
                      {k.allowedIps.length > 0 && ` · ${k.allowedIps.length === 1 ? k.allowedIps[0] : `${k.allowedIps.length} IP ranges`}`}
                    </div>
                  </td>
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
                  <td colSpan={editable ? 8 : 7} className="tbl-empty">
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
          endpoint={endpoint}
          owner={owner}
          accounts={accounts}
          liveAllowed={liveAllowed}
          liveNote={copy.live(owner)}
          onClose={close('create')}
          onCreated={(created) => setDialog({ kind: 'secret', created })}
        />
      )}
      {dialog?.kind === 'secret' && (
        <SecretModal
          title="API key created"
          subtitle={`${owner} · ${dialog.created.key.account.name} · ${dialog.created.key.label}`}
          secret={dialog.created.secret}
          note={copy.secretNote}
          onClose={close('secret')}
        />
      )}
      {dialog?.kind === 'revoke' && (
        <ConfirmDialog
          title="Revoke API key?"
          confirmLabel="Revoke key"
          onClose={close('revoke')}
          onConfirm={async () => {
            const res = await run('DELETE', `${endpoint}/${dialog.key.id}`);
            if (!res.ok) return res.error.message;
            say('Key revoked');
          }}
        >
          {copy.revoked(owner)} <strong>{dialog.key.label}</strong> (
          <code className="mono">{dialog.key.maskedKey}</code>) will be rejected immediately. This
          can&apos;t be undone.
        </ConfirmDialog>
      )}
      {!notify && <Toast message={toast} />}
    </>
  );
}

function GenerateKeyModal({
  endpoint,
  owner,
  accounts,
  liveAllowed,
  liveNote,
  onClose,
  onCreated,
}: {
  endpoint: string;
  owner: string;
  accounts: MerchantAccountOption[];
  liveAllowed: boolean;
  liveNote: string;
  onClose: () => void;
  onCreated: (c: MerchantApiKeyCreated) => void;
}) {
  const run = useApiAction();
  const [label, setLabel] = useState('');
  const [mode, setMode] = useState<PaymentMode>('test');
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [restricted, setRestricted] = useState(false);
  const [scopes, setScopes] = useState<MerchantKeyScope[]>([]);
  const [ips, setIps] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    const allowedIps = ips.split(/[\s,]+/).filter(Boolean);
    const res = await run<MerchantApiKeyCreated>('POST', endpoint, {
      label,
      mode,
      accountId,
      ...(restricted ? { scopes } : {}),
      allowedIps,
    });
    setBusy(false);
    if (res.ok) return onCreated(res.data);
    if (res.error.code === 'VALIDATION_FAILED') {
      const errs = fieldErrors(res.error);
      // One message for the list, whichever entry was wrong.
      const ipError = Object.entries(errs).find(([k]) => k.startsWith('allowedIps'))?.[1];
      setErrors({ ...errs, ...(ipError ? { allowedIps: ipError } : {}) });
    }
    else setFormError(res.error.message);
  }

  return (
    <Modal title="Generate API key" subtitle={owner} onClose={onClose} dismissible={!busy}>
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
          <fieldset className="field fieldset">
            <legend className="legend">Permissions</legend>
            <div className="choice-row">
              <label className="choice">
                <input type="radio" name="access" checked={!restricted} onChange={() => setRestricted(false)} />
                Full access
              </label>
              <label className="choice">
                <input type="radio" name="access" checked={restricted} onChange={() => setRestricted(true)} />
                Restricted
              </label>
            </div>
            {restricted && (
              <ScopePicker value={scopes} onChange={setScopes} error={errors.scopes} />
            )}
          </fieldset>
          <TextAreaField
            label="Allowed IP addresses (optional)"
            hint="Your servers' addresses or ranges, one per line, e.g. 203.0.113.7 or 203.0.113.0/24. Leave empty to allow any."
            rows={2}
            className="mono"
            value={ips}
            onChange={(e) => setIps(e.target.value)}
            error={errors.allowedIps}
          />
          {!liveAllowed && (
            <div className="modal-note">
              Live keys become available once the merchant is approved.
            </div>
          )}
          {mode === 'live' && (
            <div className="modal-note">
              <strong>Live key.</strong> {liveNote}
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

/** "Payments (read, write) · Refunds (read)": a restricted key's scopes, for the table. */
function scopeSummary(scopes: MerchantKeyScope[]): string {
  return MERCHANT_KEY_RESOURCES.flatMap((r) => {
    const access = (['read', 'write'] as const).filter((a) => scopes.includes(`${r}:${a}`));
    return access.length ? [`${MERCHANT_KEY_RESOURCE_LABELS[r]} (${access.join(', ')})`] : [];
  }).join(' · ');
}

/** Read and write per resource. Write includes nothing else: grant read too if the key needs it. */
function ScopePicker({
  value,
  onChange,
  error,
}: {
  value: MerchantKeyScope[];
  onChange: (scopes: MerchantKeyScope[]) => void;
  error?: string;
}) {
  const toggle = (scope: MerchantKeyScope) =>
    onChange(value.includes(scope) ? value.filter((s) => s !== scope) : [...value, scope]);
  return (
    <>
      <table className="tbl scope-tbl">
        <thead>
          <tr>
            <th>Resource</th>
            <th className="perm-cell">Read</th>
            <th className="perm-cell">Write</th>
          </tr>
        </thead>
        <tbody>
          {MERCHANT_KEY_RESOURCES.map((r) => (
            <tr key={r}>
              <td>{MERCHANT_KEY_RESOURCE_LABELS[r]}</td>
              {(['read', 'write'] as const).map((a) => (
                <td key={a} className="perm-cell">
                  <input
                    type="checkbox"
                    aria-label={`${MERCHANT_KEY_RESOURCE_LABELS[r]}: ${a}`}
                    checked={value.includes(`${r}:${a}`)}
                    onChange={() => toggle(`${r}:${a}`)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {error && <div className="field-err">{error}</div>}
    </>
  );
}

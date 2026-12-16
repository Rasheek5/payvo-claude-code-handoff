'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import {
  WEBHOOK_EVENT_TYPES,
  type PaymentMode,
  type WebhookEndpointCreated,
  type WebhookEndpointView,
  type WebhookEventType,
} from '@payvo/schemas';
import { fieldErrors } from '../auth/api';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { CheckboxGroup } from '../components/CheckboxGroup';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { TextField } from '../components/Field';
import { formatDate } from '../components/format';
import { useToast } from '../components/hooks';
import { Modal, ModalBody } from '../components/Modal';
import { Card } from '../components/Page';
import { Toast } from '../components/Toast';
import { Toggle } from '../components/Toggle';
import { SecretModal } from './SecretModal';
import { useApiAction } from './use-api-action';

type Dialog =
  | { kind: 'create' }
  | { kind: 'secret'; created: WebhookEndpointCreated }
  | { kind: 'delete'; endpoint: WebhookEndpointView }
  | null;

/**
 * Where Payvo sends a merchant's signed payment events: on the merchant's page for staff, and on
 * Webhooks for the merchant's team. `endpoint` is the endpoints collection, e.g.
 * /merchant/webhooks/endpoints; `deliveriesHref` links to the delivery log when it's elsewhere.
 */
export function WebhookEndpointsCard({
  endpoint,
  deliveriesHref,
  endpoints,
  editable,
  notify,
}: {
  endpoint: string;
  deliveriesHref?: string;
  endpoints: WebhookEndpointView[];
  editable: boolean;
  /** Where to show outcomes; without it the card shows its own toast. */
  notify?: (msg: string) => void;
}) {
  const [toast, showToast] = useToast();
  const say = notify ?? showToast;
  const [dialog, setDialog] = useState<Dialog>(null);
  const run = useApiAction();
  const close = (kind: NonNullable<Dialog>['kind']) => () =>
    setDialog((d) => (d?.kind === kind ? null : d));

  async function toggle(e: WebhookEndpointView) {
    const res = await run('PATCH', `${endpoint}/${e.id}`, {
      enabled: !e.enabled,
    });
    say(res.ok ? `Endpoint ${e.enabled ? 'disabled' : 'enabled'}` : res.error.message);
  }

  return (
    <>
      <Card
        title="Webhook endpoints"
        subtitle={
          <>
            Signed with <code className="mono">Payvo-Signature</code>, retried for up to 2 days.
            {deliveriesHref && (
              <>
                {' '}
                See every delivery in <Link href={deliveriesHref}>Webhooks</Link>.
              </>
            )}
          </>
        }
        actions={
          editable && (
            <Button size="sm" variant="default" onClick={() => setDialog({ kind: 'create' })}>
              + Add Endpoint
            </Button>
          )
        }
      >
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>URL</th>
                <th>Environment</th>
                <th>Events</th>
                <th>Secret</th>
                <th>Created</th>
                <th>Enabled</th>
                {editable && <th aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {endpoints.map((e) => (
                <tr key={e.id}>
                  <td>
                    <div className="td-bold mono">{e.url}</div>
                    {e.description && <div className="td-sub">{e.description}</div>}
                  </td>
                  <td>{e.mode === 'live' ? 'Live' : 'Test'}</td>
                  <td className="td-sub">{e.events.join(', ')}</td>
                  <td>
                    <span className="mpill mpill-gray">{e.maskedSecret}</span>
                  </td>
                  <td className="td-mono">{formatDate(e.createdAt)}</td>
                  <td>
                    <Toggle
                      checked={e.enabled}
                      disabled={!editable}
                      label={`Send events to ${e.url}`}
                      onChange={() => void toggle(e)}
                    />
                  </td>
                  {editable && (
                    <td className="td-actions">
                      <Button
                        size="sm"
                        variant="danger-soft"
                        onClick={() => setDialog({ kind: 'delete', endpoint: e })}
                      >
                        Delete
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
              {endpoints.length === 0 && (
                <tr>
                  <td colSpan={editable ? 7 : 6} className="tbl-empty">
                    No endpoints. Payment events are kept, but not sent anywhere.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {dialog?.kind === 'create' && (
        <AddEndpointModal
          endpoint={endpoint}
          onClose={close('create')}
          onCreated={(created) => setDialog({ kind: 'secret', created })}
        />
      )}
      {dialog?.kind === 'secret' && (
        <SecretModal
          title="Endpoint added"
          subtitle={dialog.created.endpoint.url}
          secret={dialog.created.secret}
          note="Verify each event's Payvo-Signature header with this signing secret."
          onClose={close('secret')}
        />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmDialog
          title="Delete endpoint?"
          confirmLabel="Delete endpoint"
          onClose={close('delete')}
          onConfirm={async () => {
            const res = await run('DELETE', `${endpoint}/${dialog.endpoint.id}`);
            if (!res.ok) return res.error.message;
            say('Endpoint deleted');
          }}
        >
          <code className="mono">{dialog.endpoint.url}</code> stops receiving events, and its
          delivery history is removed. To pause it instead, switch it off.
        </ConfirmDialog>
      )}
      {!notify && <Toast message={toast} />}
    </>
  );
}

function AddEndpointModal({
  endpoint,
  onClose,
  onCreated,
}: {
  endpoint: string;
  onClose: () => void;
  onCreated: (c: WebhookEndpointCreated) => void;
}) {
  const run = useApiAction();
  const [url, setUrl] = useState('');
  const [mode, setMode] = useState<PaymentMode>('test');
  const [events, setEvents] = useState<WebhookEventType[]>([...WEBHOOK_EVENT_TYPES]);
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    const res = await run<WebhookEndpointCreated>('POST', endpoint, { url, mode, events, description });
    setBusy(false);
    if (res.ok) return onCreated(res.data);
    if (res.error.code === 'VALIDATION_FAILED') setErrors(fieldErrors(res.error));
    else setFormError(res.error.message);
  }

  return (
    <Modal title="Add webhook endpoint" onClose={onClose} dismissible={!busy} wide>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <ModalBody>
          <TextField
            label="Endpoint URL"
            className="mono-input"
            placeholder="https://example.com/payvo/webhooks"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            error={errors.url}
          />
          <fieldset className="field fieldset">
            <legend className="legend">Environment</legend>
            <div className="choice-row">
              {(['test', 'live'] as const).map((m) => (
                <label key={m} className="choice">
                  <input
                    type="radio"
                    name="mode"
                    checked={mode === m}
                    onChange={() => setMode(m)}
                  />
                  {m === 'live' ? 'Live' : 'Test'}
                </label>
              ))}
            </div>
          </fieldset>
          <CheckboxGroup
            legend="Events"
            options={WEBHOOK_EVENT_TYPES.map((t) => ({ value: t, label: t }))}
            value={events}
            onChange={setEvents}
            error={errors.events}
          />
          <TextField
            label="Description (optional)"
            maxLength={200}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          {formError && <Alert tone="err">{formError}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Add endpoint
          </Button>
        </div>
      </form>
    </Modal>
  );
}

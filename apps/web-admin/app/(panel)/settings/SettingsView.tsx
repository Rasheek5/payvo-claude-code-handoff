'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import {
  emailSchema,
  formatMoney,
  NOTIFY_MAX_RECIPIENTS,
  type AutoApproveSettings,
  type Currency,
  type MaintenanceStatus,
  type NotificationSettings,
} from '@payvo/schemas';
import { Alert, Button, Card, ConfirmDialog, Modal, TextAreaField, TextField, Toast, Toggle, formatDateTime, useToast } from '@payvo/ui';
import { useApiAction } from '@payvo/ui/views';
import { CurrencyAmountsModal } from '@/components/CurrencyAmountsModal';

type Dialog = 'maintenance-on' | 'maintenance-off' | 'thresholds' | 'recipients' | null;

const amounts = (a: Partial<Record<Currency, number>>) =>
  (Object.entries(a) as [Currency, number][]).map(([c, v]) => formatMoney(v, c)).join(', ');

/**
 * Admin → Settings, "General" and "Notifications" (payvo-admin-v3). Each change saves at once and
 * is audited; maintenance mode needs a fresh email code.
 */
export function SettingsView({
  maintenance,
  notifications,
  autoApprove,
  editable,
}: {
  maintenance: MaintenanceStatus;
  notifications: NotificationSettings;
  /** Null when the role can't see Confirmations. */
  autoApprove: AutoApproveSettings | null;
  editable: boolean;
}) {
  const run = useApiAction();
  const [toast, showToast] = useToast();
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);

  async function saveNotifications(next: NotificationSettings, done: string): Promise<string | void> {
    const res = await run('PUT', '/admin/settings/notifications', next);
    if (!res.ok) return res.error.message;
    showToast(done);
    close();
  }

  const thresholds = amounts(notifications.highValue.thresholds);
  const noRecipients = notifications.recipients.length === 0;

  return (
    <>
      {maintenance.enabled && (
        <Alert tone="warn">
          <strong>Maintenance mode is on</strong> since {formatDateTime(maintenance.since!)}: new payments, checkouts, mandates and
          refunds are refused{maintenance.message ? ` with “${maintenance.message}”` : ''}.
        </Alert>
      )}
      <div className="g2">
        <Card title="General">
          <div className="card-body srows">
            <div className="srow">
              <div>
                <div className="srow-label">Auto-approve threshold</div>
                <div className="srow-desc">
                  {autoApprove
                    ? autoApprove.enabled && Object.keys(autoApprove.limits).length
                      ? `Held payments below ${amounts(autoApprove.limits)} go through`
                      : 'Off: every held payment waits for review'
                    : 'Payments held by risk rules'}
                </div>
              </div>
              <Link className="btn btn-default btn-sm" href="/confirmations">
                {autoApprove ? 'Edit on Confirmations' : 'Confirmations'}
              </Link>
            </div>
            <div className="srow">
              <div>
                <div className="srow-label">Maintenance mode</div>
                <div className="srow-desc">Pause all payment processing</div>
              </div>
              <Toggle
                label="Maintenance mode"
                checked={maintenance.enabled}
                disabled={!editable}
                onChange={(on) => setDialog(on ? 'maintenance-on' : 'maintenance-off')}
              />
            </div>
          </div>
        </Card>

        <Card title="Notifications">
          <div className="card-body srows">
            <div className="srow">
              <div>
                <div className="srow-label">Send to</div>
                <div className="srow-desc">
                  {noRecipients ? 'Nobody yet: add an address to receive these alerts' : notifications.recipients.join(', ')}
                </div>
              </div>
              {editable && (
                <Button size="sm" variant="default" onClick={() => setDialog('recipients')}>
                  Edit
                </Button>
              )}
            </div>
            <div className="srow">
              <div>
                <div className="srow-label">High-value alerts</div>
                <div className="srow-desc">{thresholds ? `Live payments of at least ${thresholds}` : 'Set an amount per currency first'}</div>
              </div>
              <div className="srow-end">
                {editable && (
                  <Button size="sm" variant="ghost" onClick={() => setDialog('thresholds')}>
                    Amounts
                  </Button>
                )}
                <Toggle
                  label="High-value alerts"
                  checked={notifications.highValue.enabled}
                  disabled={!editable}
                  onChange={(on) =>
                    on && !thresholds
                      ? setDialog('thresholds')
                      : void saveNotifications({ ...notifications, highValue: { ...notifications.highValue, enabled: on } }, `High-value alerts ${on ? 'on' : 'off'}`)
                  }
                />
              </div>
            </div>
            <div className="srow">
              <div>
                <div className="srow-label">Vendor downtime alerts</div>
                <div className="srow-desc">Alert when a vendor starts failing health checks, and when it recovers</div>
              </div>
              <Toggle
                label="Vendor downtime alerts"
                checked={notifications.vendorDowntime.enabled}
                disabled={!editable}
                onChange={(on) => void saveNotifications({ ...notifications, vendorDowntime: { enabled: on } }, `Vendor downtime alerts ${on ? 'on' : 'off'}`)}
              />
            </div>
          </div>
        </Card>
      </div>

      {dialog === 'maintenance-on' && <MaintenanceOnModal onClose={close} onDone={() => showToast('Maintenance mode on')} />}
      {dialog === 'maintenance-off' && (
        <ConfirmDialog
          title="Resume payment processing?"
          confirmLabel="Turn off maintenance mode"
          onClose={close}
          onConfirm={async () => {
            const res = await run('PUT', '/admin/settings/maintenance', { enabled: false, message: null });
            if (!res.ok) return res.error.message;
            showToast('Maintenance mode off');
          }}
        >
          Merchants can take payments, checkouts, mandates and refunds again straight away.
        </ConfirmDialog>
      )}
      {dialog === 'thresholds' && (
        <CurrencyAmountsModal
          title="High-value alerts"
          subtitle="Per currency: a live payment of at least this amount sends an alert. Leave a currency blank for no alerts."
          fieldLabel="alert at"
          blank="No alert"
          saveLabel="Save amounts"
          initial={notifications.highValue.thresholds}
          onClose={close}
          onSave={(t) =>
            saveNotifications({ ...notifications, highValue: { enabled: Object.keys(t).length > 0, thresholds: t } }, 'High-value alert amounts saved')
          }
        />
      )}
      {dialog === 'recipients' && (
        <RecipientsModal initial={notifications.recipients} onClose={close} onSave={(recipients) => saveNotifications({ ...notifications, recipients }, 'Recipients saved')} />
      )}
      <Toast message={toast} />
    </>
  );
}

function MaintenanceOnModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const run = useApiAction();
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await run('PUT', '/admin/settings/maintenance', { enabled: true, message: message.trim() || null });
    setBusy(false);
    if (!res.ok) return setError(res.error.message);
    onDone();
    onClose();
  }

  return (
    <Modal title="Pause payment processing?" subtitle="Maintenance mode" onClose={onClose} dismissible={!busy}>
      <form className="modal-body" onSubmit={submit} noValidate>
        <div className="modal-note">
          <strong>Every merchant is affected.</strong> New payments, checkouts, mandates and refunds are refused until you turn it off.
          Payments already under way still complete, and payouts carry on.
        </div>
        <TextField
          label="Message for merchants (optional)"
          placeholder="e.g. Back by 02:00 SGT"
          maxLength={200}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
        {error && <Alert tone="err">{error}</Alert>}
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" loading={busy}>
            Pause processing
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function RecipientsModal({ initial, onClose, onSave }: { initial: string[]; onClose: () => void; onSave: (r: string[]) => Promise<string | void> }) {
  const [text, setText] = useState(initial.join('\n'));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const list = text.split(/[\s,;]+/).filter(Boolean);
    if (list.length > NOTIFY_MAX_RECIPIENTS) return setError(`At most ${NOTIFY_MAX_RECIPIENTS} addresses`);
    const invalid = list.find((a) => !emailSchema.safeParse(a).success);
    if (invalid) return setError(`“${invalid}” is not a valid email address`);
    setBusy(true);
    const failure = await onSave(list.map((a) => emailSchema.parse(a)));
    setBusy(false);
    if (failure) setError(failure);
  }

  return (
    <Modal title="Notification recipients" subtitle="High-value and vendor downtime alerts" onClose={onClose} dismissible={!busy}>
      <form className="modal-body" onSubmit={submit} noValidate>
        <TextAreaField
          label="Email addresses"
          hint="One per line, e.g. your operations team's shared inbox."
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {error && <Alert tone="err">{error}</Alert>}
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}

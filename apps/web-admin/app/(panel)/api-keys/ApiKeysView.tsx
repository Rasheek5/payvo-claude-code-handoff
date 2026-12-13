'use client';
import { useMemo, useState } from 'react';
import {
  API_KEY_SCOPE_LABELS,
  type ApiKeyCreated,
  type ApiKeyStatus,
  type ApiKeySummary,
  type ApiKeyType,
} from '@payvo/schemas';
import {
  Button,
  Card,
  ConfirmDialog,
  FilterPills,
  PageHeader,
  Toast,
  formatDate,
  formatRelative,
  useToast,
} from '@payvo/ui';
import { useApiAction } from '@/lib/use-api-action';
import { CreateKeyModal } from './CreateKeyModal';
import { SecretModal } from '@/components/SecretModal';

type Dialog =
  | { kind: 'create' }
  | { kind: 'secret'; created: ApiKeyCreated; rotated: boolean }
  | { kind: 'revoke' | 'rotate'; key: ApiKeySummary }
  | null;

const TYPE_OPTIONS: { value: ApiKeyType | null; label: string }[] = [
  { value: null, label: 'All' },
  { value: 'live', label: 'Live' },
  { value: 'test', label: 'Test' },
  { value: 'sandbox', label: 'Sandbox' },
];

const STATUS_BADGE: Record<ApiKeyStatus, string> = {
  active: 'b-green',
  expired: 'b-gray',
  revoked: 'b-red',
};

/** API Keys page body: header action, keys table and its dialogs. */
export function ApiKeysView({ keys, editable }: { keys: ApiKeySummary[]; editable: boolean }) {
  const [type, setType] = useState<ApiKeyType | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [toast, showToast] = useToast();
  const run = useApiAction();
  const visible = useMemo(() => keys.filter((k) => !type || k.type === type), [keys, type]);
  // A dialog closes only itself: rotate hands over to the secret modal before its own close runs.
  const close = (kind: NonNullable<Dialog>['kind']) => () =>
    setDialog((d) => (d?.kind === kind ? null : d));

  return (
    <>
      <PageHeader
        title="API Keys"
        subtitle="Keys for Payvo's internal services and integrations. A secret is shown once, when the key is created or rotated."
        actions={
          editable && <Button onClick={() => setDialog({ kind: 'create' })}>+ Create Key</Button>
        }
      />
      <Card
        title="Platform keys"
        subtitle={`${keys.filter((k) => k.status === 'active').length} active`}
      >
        <div className="filters card-filters">
          <FilterPills
            label="Filter by type"
            options={TYPE_OPTIONS}
            value={type}
            onChange={setType}
          />
        </div>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Label</th>
                <th>Key</th>
                <th>Scopes</th>
                <th>Status</th>
                <th>Created</th>
                <th>Expires</th>
                <th>Last used</th>
                {editable && <th aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {visible.map((k) => (
                <tr key={k.id}>
                  <td>
                    <div className="td-bold">{k.label}</div>
                    <div className="td-sub">{k.createdBy ?? '—'}</div>
                  </td>
                  <td>
                    <span className={`mpill${k.type === 'live' ? '' : ' mpill-gray'}`}>
                      {k.maskedKey}
                    </span>
                  </td>
                  <td
                    className="td-sub"
                    title={k.scopes.map((s) => API_KEY_SCOPE_LABELS[s]).join('\n')}
                  >
                    {k.scopes.length === 1 ? k.scopes[0] : `${k.scopes.length} scopes`}
                  </td>
                  <td>
                    <span className={`badge ${STATUS_BADGE[k.status]}`}>
                      {k.status[0]!.toUpperCase() + k.status.slice(1)}
                    </span>
                  </td>
                  <td className="td-mono">{formatDate(k.createdAt)}</td>
                  <td className="td-mono">{k.expiresAt ? formatDate(k.expiresAt) : 'Never'}</td>
                  <td className="td-mono">
                    {k.lastUsedAt ? formatRelative(k.lastUsedAt) : 'Never'}
                  </td>
                  {editable && (
                    <td className="td-actions">
                      {k.status !== 'revoked' && (
                        <Button
                          size="sm"
                          variant="default"
                          onClick={() => setDialog({ kind: 'rotate', key: k })}
                        >
                          Rotate
                        </Button>
                      )}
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
              {visible.length === 0 && (
                <tr>
                  <td colSpan={editable ? 8 : 7} className="tbl-empty">
                    {keys.length === 0 ? 'No API keys yet.' : 'No keys of this type.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {dialog?.kind === 'create' && (
        <CreateKeyModal
          onClose={close('create')}
          onCreated={(created) => setDialog({ kind: 'secret', created, rotated: false })}
        />
      )}
      {dialog?.kind === 'secret' && (
        <SecretModal
          title={dialog.rotated ? 'Key rotated' : 'API key created'}
          subtitle={dialog.created.key.label}
          secret={dialog.created.secret}
          note={dialog.rotated && 'The previous key has been revoked.'}
          onClose={close('secret')}
        />
      )}
      {dialog?.kind === 'revoke' && (
        <ConfirmDialog
          title="Revoke API key?"
          confirmLabel="Revoke key"
          onClose={close('revoke')}
          onConfirm={async () => {
            const res = await run('POST', `/admin/api-keys/${dialog.key.id}/revoke`);
            if (!res.ok) return res.error.message;
            showToast('Key revoked');
          }}
        >
          Requests using <strong>{dialog.key.label}</strong> (
          <code className="mono">{dialog.key.maskedKey}</code>) will be rejected immediately. This
          can't be undone.
        </ConfirmDialog>
      )}
      {dialog?.kind === 'rotate' && (
        <RotateDialog
          keySummary={dialog.key}
          onClose={close('rotate')}
          onRotated={(created) => setDialog({ kind: 'secret', created, rotated: true })}
        />
      )}
      <Toast message={toast} />
    </>
  );
}

function RotateDialog({
  keySummary,
  onClose,
  onRotated,
}: {
  keySummary: ApiKeySummary;
  onClose: () => void;
  onRotated: (created: ApiKeyCreated) => void;
}) {
  const run = useApiAction();
  return (
    <ConfirmDialog
      title="Rotate API key?"
      confirmLabel="Rotate key"
      tone="primary"
      onClose={onClose}
      onConfirm={async () => {
        const res = await run<ApiKeyCreated>('POST', `/admin/api-keys/${keySummary.id}/rotate`);
        if (!res.ok) return res.error.message;
        onRotated(res.data);
      }}
    >
      A new secret is issued for <strong>{keySummary.label}</strong> with the same scopes and
      lifetime, and the current key (<code className="mono">{keySummary.maskedKey}</code>) stops
      working immediately. Update the services using it.
    </ConfirmDialog>
  );
}

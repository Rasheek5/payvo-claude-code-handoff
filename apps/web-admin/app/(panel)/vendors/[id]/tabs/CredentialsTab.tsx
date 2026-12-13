'use client';
import { useState } from 'react';
import type { HealthCheckView, VendorCredentialView, VendorDetail } from '@payvo/schemas';
import { Button, Card, ConfirmDialog, formatDate, formatRelative } from '@payvo/ui';
import { useApiAction } from '@/lib/use-api-action';
import { AddCredentialModal } from './AddCredentialModal';

export function CredentialsTab({
  vendor,
  editable,
  notify,
}: {
  vendor: VendorDetail;
  editable: boolean;
  notify: (msg: string) => void;
}) {
  const run = useApiAction();
  const [adding, setAdding] = useState(false);
  const [revoking, setRevoking] = useState<VendorCredentialView | null>(null);
  const [testing, setTesting] = useState<string | null>(null);

  async function test(c: VendorCredentialView) {
    setTesting(c.id);
    const res = await run<HealthCheckView>(
      'POST',
      `/admin/vendors/${vendor.id}/credentials/${c.id}/check`,
    );
    setTesting(null);
    if (!res.ok) return notify(res.error.message);
    notify(
      res.data.ok
        ? `Connected to ${vendor.name} in ${res.data.latencyMs} ms`
        : `Connection failed: ${res.data.error}`,
    );
  }

  return (
    <>
      <Card
        title="API credentials"
        subtitle="Secrets are encrypted at rest and never shown again after saving."
        actions={
          editable && (
            <Button size="sm" onClick={() => setAdding(true)}>
              + Add credential
            </Button>
          )
        }
      >
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Label</th>
                <th>Type</th>
                <th>Key ID</th>
                <th>Secret</th>
                <th>Last test</th>
                <th>Status</th>
                <th>Created</th>
                {editable && <th aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {vendor.credentials.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div className="td-bold">{c.label}</div>
                    <div className="td-sub">{c.createdBy ?? '—'}</div>
                  </td>
                  <td>
                    <span className={`mpill${c.type === 'live' ? '' : ' mpill-gray'}`}>
                      {c.type}
                    </span>
                  </td>
                  <td className="td-mono">{c.keyId}</td>
                  <td className="td-mono">
                    {c.maskedSecret}
                    {c.hasWebhookSecret && <div className="td-sub">+ webhook secret</div>}
                  </td>
                  <td>
                    <LastCheck check={c.lastCheck} />
                  </td>
                  <td>
                    <span className={`badge ${c.status === 'active' ? 'b-green' : 'b-red'}`}>
                      {c.status === 'active' ? 'Active' : 'Revoked'}
                    </span>
                  </td>
                  <td className="td-mono">{formatDate(c.createdAt)}</td>
                  {editable && (
                    <td className="td-actions">
                      {c.status === 'active' && (
                        <>
                          <Button
                            size="sm"
                            variant="default"
                            loading={testing === c.id}
                            onClick={() => void test(c)}
                          >
                            Test
                          </Button>
                          <Button size="sm" variant="danger-soft" onClick={() => setRevoking(c)}>
                            Revoke
                          </Button>
                        </>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {vendor.credentials.length === 0 && (
                <tr>
                  <td colSpan={editable ? 8 : 7} className="tbl-empty">
                    No credentials yet. Add one to activate this vendor.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      {adding && (
        <AddCredentialModal
          vendor={vendor}
          onClose={() => setAdding(false)}
          onSaved={() => notify('Credential saved')}
        />
      )}
      {revoking && (
        <ConfirmDialog
          title="Revoke credential?"
          confirmLabel="Revoke"
          onClose={() => setRevoking(null)}
          onConfirm={async () => {
            const res = await run(
              'POST',
              `/admin/vendors/${vendor.id}/credentials/${revoking.id}/revoke`,
            );
            if (!res.ok) return res.error.message;
            notify('Credential revoked');
          }}
        >
          Payvo will stop using <strong>{revoking.label}</strong> (
          <code className="mono">{revoking.keyId}</code>) immediately. Also roll the key in the{' '}
          {vendor.name} dashboard if it may be compromised.
        </ConfirmDialog>
      )}
    </>
  );
}

function LastCheck({ check }: { check: HealthCheckView | null }) {
  if (!check) return <span className="td-sub">Never</span>;
  return (
    <span title={check.error ?? undefined}>
      <span className={`badge ${check.ok ? 'b-green' : 'b-red'}`}>
        {check.ok ? `OK · ${check.latencyMs} ms` : 'Failed'}
      </span>
      <div className="td-sub">{formatRelative(check.checkedAt)}</div>
    </span>
  );
}

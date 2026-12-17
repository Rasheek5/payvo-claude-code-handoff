'use client';
import { useState } from 'react';
import { AUDIT_PAGE_SIZE, type AuditEntryView, type AuditPage } from '@payvo/schemas';
import { api } from '../auth/api';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { FilterPills } from '../components/FilterPills';
import { formatDateTime } from '../components/format';
import { Card } from '../components/Page';
import { apiPath, type Audience } from './audience';

/** Filter by action prefix (actions are namespaced "<area>.<verb>"). */
const CATEGORIES: Record<Audience, { value: string | null; label: string }[]> = {
  admin: [
    { value: null, label: 'All' },
    { value: 'auth.', label: 'Sign-in & setup' },
    { value: 'admin.', label: 'Team' },
    { value: 'merchant.', label: 'Merchants' },
    { value: 'api_key.', label: 'API keys' },
  ],
  merchant: [
    { value: null, label: 'All' },
    { value: 'auth.', label: 'Sign-in' },
    { value: 'merchant.api_key_', label: 'API keys' },
    { value: 'merchant.profile', label: 'Business profile' },
    { value: 'webhook_', label: 'Webhooks' },
    { value: 'refund.', label: 'Refunds' },
    { value: 'mandate.', label: 'Mandates' },
    { value: 'settlement.', label: 'Settlements' },
    { value: 'invoice.', label: 'Billing' },
  ],
};

/**
 * Audit Log events, newest first, with an area filter and "Load more" (/audit-log in both panels).
 * A merchant sees its own trail; the API leaves out who at Payvo acted and from where.
 */
export function AuditLogView({ audience, initial }: { audience: Audience; initial: AuditPage }) {
  const [category, setCategory] = useState<string | null>(null);
  const [entries, setEntries] = useState<AuditEntryView[]>(initial.data);
  const [cursor, setCursor] = useState<string | null>(initial.nextCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load(cat: string | null, from: string | null) {
    setLoading(true);
    setError(null);
    const qs = new URLSearchParams({ limit: String(AUDIT_PAGE_SIZE) });
    if (cat) qs.set('actionPrefix', cat);
    if (from) qs.set('cursor', from);
    const res = await api<AuditPage>('GET', apiPath(audience, `/audit-log?${qs}`));
    setLoading(false);
    if (!res.ok) return setError(res.error.message);
    setEntries((cur) => (from ? [...cur, ...res.data.data] : res.data.data));
    setCursor(res.data.nextCursor);
  }

  function changeCategory(cat: string | null) {
    setCategory(cat);
    void load(cat, null);
  }

  return (
    <Card title="Events" subtitle="Newest first">
      <div className="filters card-filters">
        <FilterPills
          label="Filter by area"
          options={CATEGORIES[audience]}
          value={category}
          onChange={changeCategory}
        />
      </div>
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Time</th>
              <th>Actor</th>
              <th>Action</th>
              <th>Target</th>
              <th>IP</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id}>
                <td className="td-mono">{formatDateTime(e.createdAt)}</td>
                <td className="td-bold">{actorLabel(e, audience)}</td>
                <td>
                  <span className="mpill">{e.action}</span>
                </td>
                <td className="td-mono">
                  {e.entityType ? `${e.entityType} ${shortId(e.entityId)}` : '—'}
                </td>
                <td className="td-mono">{e.ip ?? '—'}</td>
                <td>
                  <Diff before={e.before} after={e.after} />
                </td>
              </tr>
            ))}
            {entries.length === 0 && !loading && (
              <tr>
                <td colSpan={6} className="tbl-empty">
                  No events yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {error && (
        <div className="card-body">
          <Alert tone="err">{error}</Alert>
        </div>
      )}
      {cursor && (
        <div className="load-more">
          <Button
            size="sm"
            variant="default"
            loading={loading}
            onClick={() => void load(category, cursor)}
          >
            Load more
          </Button>
        </div>
      )}
    </Card>
  );
}

function actorLabel(e: AuditEntryView, audience: Audience): string {
  if (e.actorType === 'SYSTEM') return audience === 'admin' ? 'System' : 'Payvo';
  if (e.actorType === 'ADMIN' && audience === 'merchant') return 'Payvo support';
  return e.actorEmail ?? (e.actorType === 'ADMIN' ? 'Admin (removed)' : audience === 'admin' ? 'Merchant user (removed)' : 'Former team member');
}

function shortId(id: string | null): string {
  return id ? `…${id.slice(-6)}` : '';
}

function Diff({ before, after }: { before: unknown; after: unknown }) {
  if (before == null && after == null) return <span className="td-sub">—</span>;
  return (
    <details className="audit-diff">
      <summary>View</summary>
      <pre>{JSON.stringify(before == null ? after : { before, after }, null, 2)}</pre>
    </details>
  );
}

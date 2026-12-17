'use client';
import { useState } from 'react';
import { AUDIT_PAGE_SIZE, type AuditEntryView, type AuditPage } from '@payvo/schemas';
import { useApiInfiniteQuery } from '../data/query';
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
    { value: 'security.', label: 'Security alerts' },
    { value: 'admin.', label: 'Team' },
    { value: 'merchant.', label: 'Merchants' },
    { value: 'api_key.', label: 'API keys' },
    { value: 'privacy.', label: 'Customer data' },
    { value: 'sandbox.', label: 'Dev Sandbox' },
  ],
  merchant: [
    { value: null, label: 'All' },
    { value: 'auth.', label: 'Sign-in' },
    { value: 'security.', label: 'Security alerts' },
    { value: 'merchant.api_key_', label: 'API keys' },
    { value: 'merchant.profile', label: 'Business profile' },
    { value: 'webhook_', label: 'Webhooks' },
    { value: 'refund.', label: 'Refunds' },
    { value: 'mandate.', label: 'Mandates' },
    { value: 'settlement.', label: 'Settlements' },
    { value: 'invoice.', label: 'Billing' },
    { value: 'privacy.', label: 'Customer data' },
    { value: 'sandbox.', label: 'Dev Sandbox' },
  ],
};

/**
 * Audit Log events, newest first, with an area filter and "Load more" (/audit-log in both panels).
 * A merchant sees its own trail; the API leaves out who at Payvo acted and from where.
 */
export function AuditLogView({ audience, initial }: { audience: Audience; initial: AuditPage }) {
  const [category, setCategory] = useState<string | null>(null);
  const pages = useApiInfiniteQuery<AuditPage>({
    key: [audience, 'audit-log', category],
    pageUrl: (cursor) => {
      const qs = new URLSearchParams({ limit: String(AUDIT_PAGE_SIZE) });
      if (category) qs.set('actionPrefix', category);
      if (cursor) qs.set('cursor', cursor);
      return apiPath(audience, `/audit-log?${qs}`);
    },
    nextCursor: (page) => page.nextCursor,
    // The server rendered the unfiltered first page.
    initialPage: category === null ? initial : undefined,
  });
  const entries = pages.data?.pages.flatMap((p) => p.data) ?? [];
  const error = pages.error?.message ?? null;

  return (
    <Card title="Events" subtitle="Newest first">
      <div className="filters card-filters">
        <FilterPills
          label="Filter by area"
          options={CATEGORIES[audience]}
          value={category}
          onChange={setCategory}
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
            {entries.length === 0 && !pages.isFetching && (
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
      {pages.hasNextPage && (
        <div className="load-more">
          <Button
            size="sm"
            variant="default"
            loading={pages.isFetchingNextPage}
            onClick={() => void pages.fetchNextPage()}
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

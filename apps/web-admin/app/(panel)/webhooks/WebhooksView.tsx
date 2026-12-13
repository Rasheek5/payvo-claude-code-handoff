'use client';
import Link from 'next/link';
import {
  DELIVERY_STATUSES,
  type DeliveryPage,
  type DeliveryStatus,
  type DeliveryView,
} from '@payvo/schemas';
import {
  Button,
  Card,
  PageHeader,
  Toast,
  formatDateTime,
  formatRelative,
  useToast,
} from '@payvo/ui';
import { DELIVERY_STATUS } from '@/lib/payments-format';
import { useApiAction } from '@/lib/use-api-action';

export type DeliveryFilters = { status?: DeliveryStatus; merchantId?: string; cursor?: string };

/** Outbound merchant webhooks: every delivery, its retries, and manual retry of failed ones. */
export function WebhooksView({
  page,
  filters,
  editable,
}: {
  page: DeliveryPage;
  filters: DeliveryFilters;
  editable: boolean;
}) {
  const run = useApiAction();
  const [toast, showToast] = useToast();
  const href = (f: DeliveryFilters) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v) qs.set(k, v);
    return `/webhooks${qs.size ? `?${qs}` : ''}`;
  };
  const merchantName = filters.merchantId ? page.data[0]?.merchant.legalName : undefined;

  async function retry(d: DeliveryView) {
    const res = await run('POST', `/admin/webhooks/deliveries/${d.id}/retry`);
    showToast(res.ok ? 'Queued for delivery' : res.error.message);
  }

  return (
    <>
      <PageHeader
        title="Webhooks"
        subtitle="Signed payment events sent to merchant endpoints. Failed sends are retried for up to 2 days."
      />
      <div className="filters" role="group" aria-label="Filter deliveries">
        {[undefined, ...DELIVERY_STATUSES].map((s) => (
          <Link
            key={s ?? 'all'}
            href={href({ ...filters, status: s, cursor: undefined })}
            className={`fbtn${filters.status === s ? ' active' : ''}`}
            aria-current={filters.status === s ? 'true' : undefined}
            replace
            scroll={false}
          >
            {s ? DELIVERY_STATUS[s].label : 'All'}
          </Link>
        ))}
        {filters.merchantId && (
          <Link
            href={href({ ...filters, merchantId: undefined, cursor: undefined })}
            className="fbtn active"
            replace
            scroll={false}
          >
            {merchantName ?? 'One merchant'} ✕
          </Link>
        )}
      </div>
      <Card title="Deliveries">
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Event</th>
                <th>Merchant</th>
                <th>Endpoint</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Last response</th>
                <th>Created</th>
                {editable && <th aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {page.data.map((d) => (
                <tr key={d.id}>
                  <td>
                    <div className="td-bold">{d.eventType}</div>
                    <div className="td-sub mono">
                      {d.eventId}
                      {d.mode === 'test' && <span className="mpill mpill-gray">test</span>}
                    </div>
                  </td>
                  <td>
                    <Link href={`/merchants/${d.merchant.id}?tab=webhooks`}>
                      {d.merchant.legalName}
                    </Link>
                  </td>
                  <td className="td-sub mono">{d.endpointUrl}</td>
                  <td>
                    <span className={`badge ${DELIVERY_STATUS[d.status].badge}`}>
                      {d.status === 'pending' && d.attempts === 0
                        ? 'Queued'
                        : DELIVERY_STATUS[d.status].label}
                    </span>
                    {d.status === 'pending' && d.nextAttemptAt && (
                      <div className="td-sub">next {formatRelative(d.nextAttemptAt)}</div>
                    )}
                  </td>
                  <td className="td-mono">{d.attempts}</td>
                  <td className="td-sub">
                    {d.lastError ?? (d.lastStatusCode ? `HTTP ${d.lastStatusCode}` : '—')}
                  </td>
                  <td className="td-mono">{formatDateTime(d.createdAt)}</td>
                  {editable && (
                    <td className="td-actions">
                      {d.status === 'failed' && (
                        <Button size="sm" variant="default" onClick={() => void retry(d)}>
                          Retry
                        </Button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {page.data.length === 0 && (
                <tr>
                  <td colSpan={editable ? 8 : 7} className="tbl-empty">
                    No deliveries
                    {filters.status || filters.merchantId
                      ? ' match these filters'
                      : ' yet. Add an endpoint on a merchant to start sending events'}
                    .
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {(filters.cursor || page.nextCursor) && (
          <div className="card-foot">
            {filters.cursor ? (
              <Link
                className="btn btn-default btn-sm"
                href={href({ ...filters, cursor: undefined })}
                scroll={false}
              >
                ← Newest
              </Link>
            ) : (
              <span />
            )}
            {page.nextCursor && (
              <Link
                className="btn btn-default btn-sm"
                href={href({ ...filters, cursor: page.nextCursor })}
                scroll={false}
              >
                Older →
              </Link>
            )}
          </div>
        )}
      </Card>
      <Toast message={toast} />
    </>
  );
}

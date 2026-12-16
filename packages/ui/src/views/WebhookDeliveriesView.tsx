'use client';
import Link from 'next/link';
import { DELIVERY_STATUSES, type DeliveryPage, type DeliveryView } from '@payvo/schemas';
import { Button } from '../components/Button';
import { formatDateTime, formatRelative } from '../components/format';
import { useToast } from '../components/hooks';
import { Card } from '../components/Page';
import { Toast } from '../components/Toast';
import { apiPath, type Audience } from './audience';
import { deliveryQuery, type DeliveryFilters } from './delivery-filters';
import { DELIVERY_STATUS } from './status';
import { useApiAction } from './use-api-action';

const href = (f: DeliveryFilters) => {
  const qs = deliveryQuery(f);
  return `/webhooks${qs.size ? `?${qs}` : ''}`;
};

/**
 * Outbound webhook deliveries (/webhooks in both panels): every send, its retries, and a manual
 * retry of failed ones. Staff see every merchant's; a merchant sees its own.
 */
export function WebhookDeliveriesView({
  audience,
  page,
  filters,
  editable,
}: {
  audience: Audience;
  page: DeliveryPage;
  filters: DeliveryFilters;
  editable: boolean;
}) {
  const admin = audience === 'admin';
  const run = useApiAction();
  const [toast, showToast] = useToast();
  const merchantName = filters.merchantId ? page.data[0]?.merchant.legalName : undefined;
  const columns = 6 + (admin ? 1 : 0) + (editable ? 1 : 0);

  async function retry(d: DeliveryView) {
    const res = await run('POST', apiPath(audience, `/webhooks/deliveries/${d.id}/retry`));
    showToast(res.ok ? 'Queued for delivery' : res.error.message);
  }

  return (
    <>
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
        {admin && filters.merchantId && (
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
                {admin && <th>Merchant</th>}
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
                  {admin && (
                    <td>
                      <Link href={`/merchants/${d.merchant.id}?tab=webhooks`}>
                        {d.merchant.legalName}
                      </Link>
                    </td>
                  )}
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
                  <td colSpan={columns} className="tbl-empty">
                    No deliveries
                    {filters.status || filters.merchantId
                      ? ' match these filters'
                      : admin
                        ? ' yet. Add an endpoint on a merchant to start sending events'
                        : ' yet. Add an endpoint to start receiving events'}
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

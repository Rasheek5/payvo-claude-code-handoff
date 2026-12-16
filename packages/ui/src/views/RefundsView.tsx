import Link from 'next/link';
import { REFUND_REASON_LABELS, REFUND_STATUSES, formatMoney, type AdminRefundPage, type RefundStatus } from '@payvo/schemas';
import { formatDateTime } from '../components/format';
import { Card } from '../components/Page';
import type { Audience } from './audience';
import { Stat } from './InsightCards';
import { REFUND_STATUS } from './status';

const hrefFor = (status?: RefundStatus, cursor?: string) => {
  const q = new URLSearchParams();
  if (status) q.set('status', status);
  if (cursor) q.set('cursor', cursor);
  return q.size ? `/refunds?${q}` : '/refunds';
};

/** The Refunds page body (/refunds in both panels): stats, status filter, table and paging. Admins also see the merchant. */
export function RefundsView({ audience, page, status, cursor }: { audience: Audience; page: AdminRefundPage; status?: RefundStatus; cursor?: string }) {
  const { stats, data, nextCursor } = page;
  const admin = audience === 'admin';
  const columns = admin ? 9 : 8;
  return (
    <>
      <div className="g4">
        <Stat label="Pending" tone="amber" value={stats.pending} change="Waiting on the vendor" />
        <Stat label="Succeeded (30 days)" tone="green" value={stats.succeeded30d} />
        <Stat label="Failed (30 days)" tone="red" value={stats.failed30d} change="Amount returned to the payment" />
      </div>
      <div className="filters" role="group" aria-label="Filter refunds">
        <Link href={hrefFor()} className={`fbtn${!status ? ' active' : ''}`} aria-current={!status ? 'true' : undefined}>
          All
        </Link>
        {REFUND_STATUSES.map((s) => (
          <Link key={s} href={hrefFor(s)} className={`fbtn${s === status ? ' active' : ''}`} aria-current={s === status ? 'true' : undefined}>
            {REFUND_STATUS[s].label}
          </Link>
        ))}
      </div>
      <Card title="Refunds">
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Refund</th>
                {admin && <th>Merchant</th>}
                <th>Payment</th>
                <th>Amount</th>
                <th>Reason</th>
                <th>Requested by</th>
                <th>Vendor</th>
                <th>Status</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id}>
                  <td className="mono">
                    {r.id}
                    {r.mode === 'test' && <span className="mpill mpill-gray"> test</span>}
                    {!admin && <div className="td-sub">{r.account.name} account</div>}
                  </td>
                  {admin && (
                    <td className="td-bold">
                      <Link href={`/merchants/${r.merchant.id}?tab=payments`} className="plain-link">
                        {r.merchant.legalName}
                      </Link>
                      <div className="td-sub">{r.account.name} account</div>
                    </td>
                  )}
                  <td className="mono td-sub">{r.paymentId}</td>
                  <td className="td-bold mono nowrap">{formatMoney(r.amount, r.currency)}</td>
                  <td className="td-sub">
                    {REFUND_REASON_LABELS[r.reason]}
                    {r.note && <div title={r.note}>“{r.note.length > 40 ? `${r.note.slice(0, 40)}…` : r.note}”</div>}
                  </td>
                  <td className="td-sub">{r.initiatedBy.name}</td>
                  <td className="td-sub">{r.vendor?.name ?? '—'}</td>
                  <td>
                    <span className={`badge ${REFUND_STATUS[r.status].badge}`} title={r.failure?.message}>
                      {REFUND_STATUS[r.status].label}
                    </span>
                  </td>
                  <td className="td-sub nowrap">{formatDateTime(r.createdAt)}</td>
                </tr>
              ))}
              {data.length === 0 && (
                <tr>
                  <td colSpan={columns} className="tbl-empty">
                    No refunds here.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {(nextCursor || cursor) && (
          <div className="card-foot">
            {cursor && (
              <Link href={hrefFor(status)} className="btn btn-default btn-sm">
                ← Newest
              </Link>
            )}
            {nextCursor && (
              <Link href={hrefFor(status, nextCursor)} className="btn btn-default btn-sm">
                Older →
              </Link>
            )}
          </div>
        )}
      </Card>
    </>
  );
}

/** Query for GET {admin|merchant}/refunds from the page's search params (validated). */
export function refundsQuery(params: { status?: string; cursor?: string }, status?: RefundStatus): URLSearchParams {
  const q = new URLSearchParams({ limit: '50' });
  if (status) q.set('status', status);
  if (params.cursor && /^[A-Za-z0-9_-]{1,64}$/.test(params.cursor)) q.set('cursor', params.cursor);
  return q;
}

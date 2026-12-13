import type { Metadata } from 'next';
import Link from 'next/link';
import {
  REFUND_REASON_LABELS,
  REFUND_STATUSES,
  refundStatusSchema,
  type AdminRefundPage,
  type RefundStatus,
} from '@payvo/schemas';
import { Card, PageHeader, formatDateTime } from '@payvo/ui';
import { NoAccess } from '@/components/States';
import { REFUND_STATUS } from '@/lib/money-ops-format';
import { formatMoney } from '@/lib/payments-format';
import { serverGet } from '@/lib/server-api';
import { canView, requireSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Refunds' };

type Search = Promise<{ status?: string; cursor?: string }>;

const hrefFor = (status?: RefundStatus, cursor?: string) => {
  const q = new URLSearchParams();
  if (status) q.set('status', status);
  if (cursor) q.set('cursor', cursor);
  return q.size ? `/refunds?${q}` : '/refunds';
};

/**
 * Refunds across merchants (owner decision 2026-12-13: merchants refund through the API and
 * staff from a payment's detail, with no approval step). Each goes to the payment's vendor.
 */
export default async function RefundsPage({ searchParams }: { searchParams: Search }) {
  const me = await requireSession();
  if (!canView(me, 'refunds')) return <NoAccess module="refunds" />;
  const params = await searchParams;
  const status = refundStatusSchema.safeParse(params.status).data;
  const q = new URLSearchParams({ limit: '50' });
  if (status) q.set('status', status);
  if (params.cursor && /^[A-Za-z0-9_-]{1,64}$/.test(params.cursor)) q.set('cursor', params.cursor);
  const { stats, data, nextCursor } = await serverGet<AdminRefundPage>(`/admin/refunds?${q}`);

  return (
    <>
      <PageHeader
        title="Refunds"
        subtitle="Refunds sent to vendors for merchants' customers. Refund a payment from its detail in Merchants."
      />
      <div className="g4">
        <div className="sc">
          <div className="sc-label">Pending</div>
          <div className="sc-val amber">{stats.pending}</div>
          <div className="sc-change flat">Waiting on the vendor</div>
        </div>
        <div className="sc">
          <div className="sc-label">Succeeded (30 days)</div>
          <div className="sc-val green">{stats.succeeded30d}</div>
        </div>
        <div className="sc">
          <div className="sc-label">Failed (30 days)</div>
          <div className="sc-val red">{stats.failed30d}</div>
          <div className="sc-change flat">Amount returned to the payment</div>
        </div>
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
                <th>Merchant</th>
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
                  </td>
                  <td className="td-bold">
                    <Link href={`/merchants/${r.merchant.id}?tab=payments`} className="plain-link">
                      {r.merchant.legalName}
                    </Link>
                    <div className="td-sub">{r.account.name} account</div>
                  </td>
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
                  <td colSpan={9} className="tbl-empty">
                    No refunds here.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {(nextCursor || params.cursor) && (
          <div className="card-foot">
            {params.cursor && (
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

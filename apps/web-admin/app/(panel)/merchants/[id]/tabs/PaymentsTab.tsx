'use client';
import Link from 'next/link';
import { useState } from 'react';
import {
  PAYMENT_METHOD_INFO,
  PAYMENT_STATUSES,
  type AdminPaymentPage,
  type AdminPaymentView,
  type MerchantAccountOption,
} from '@payvo/schemas';
import { Card, formatDateTime } from '@payvo/ui';
import { SelectNav } from '@payvo/ui/views';
import { PAYMENT_STATUS, formatMoney } from '@/lib/payments-format';
import type { PaymentFilters } from '../MerchantDetailView';
import { PaymentModal, type RefundAccess } from '@/components/PaymentModal';

const MODES = [
  { value: undefined, label: 'All' },
  { value: 'live', label: 'Live' },
  { value: 'test', label: 'Test' },
] as const;

/** Merchant payments with the vendor and the fee captured when the vendor accepted each one. */
export function PaymentsTab({
  merchantId,
  page,
  filters,
  accounts,
  refunds,
}: {
  merchantId: string;
  page: AdminPaymentPage;
  filters: PaymentFilters;
  accounts: MerchantAccountOption[];
  refunds: RefundAccess;
}) {
  const [open, setOpen] = useState<AdminPaymentView | null>(null);
  const href = (f: PaymentFilters) => {
    const qs = new URLSearchParams({ tab: 'payments' });
    for (const [k, v] of Object.entries(f)) if (v) qs.set(k, v);
    return `/merchants/${merchantId}?${qs}`;
  };
  const pill = (active: boolean) => `fbtn${active ? ' active' : ''}`;

  return (
    <Card
      title="Payments"
      subtitle="Newest first. Vendor fees are captured when the vendor accepts a payment and never recalculated."
    >
      <div className="filters card-filters" role="group" aria-label="Filter payments">
        {MODES.map((m) => (
          <Link
            key={m.label}
            href={href({ ...filters, mode: m.value, cursor: undefined })}
            className={pill(filters.mode === m.value)}
            replace
            scroll={false}
          >
            {m.label}
          </Link>
        ))}
        <span className="filter-sep" aria-hidden />
        {PAYMENT_STATUSES.filter((s) => s !== 'created').map((s) => (
          <Link
            key={s}
            href={href({
              ...filters,
              status: filters.status === s ? undefined : s,
              cursor: undefined,
            })}
            className={pill(filters.status === s)}
            replace
            scroll={false}
          >
            {PAYMENT_STATUS[s].label}
          </Link>
        ))}
        {accounts.length > 1 && (
          <>
            <span className="filter-sep" aria-hidden />
            <SelectNav
              label="Account"
              value={filters.accountId ?? ''}
              options={[
                {
                  value: '',
                  label: 'All accounts',
                  href: href({ ...filters, accountId: undefined, cursor: undefined }),
                },
                ...accounts.map((a) => ({
                  value: a.id,
                  label: a.name,
                  href: href({ ...filters, accountId: a.id, cursor: undefined }),
                })),
              ]}
            />
          </>
        )}
      </div>
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Payment</th>
              <th>Amount</th>
              <th>Method</th>
              <th>Status</th>
              <th>Vendor</th>
              <th>Vendor fee</th>
              <th>Created</th>
            </tr>
          </thead>
          <tbody>
            {page.data.map((p) => (
              <tr key={p.id}>
                <td>
                  <button type="button" className="link-btn mono" onClick={() => setOpen(p)}>
                    {p.id}
                  </button>
                  <div className="td-sub">
                    {p.reference}
                    {accounts.length > 1 && ` · ${p.account.name}`}
                    {p.mode === 'test' && <span className="mpill mpill-gray">test</span>}
                  </div>
                </td>
                <td className="td-mono td-bold">{formatMoney(p.amount, p.currency)}</td>
                <td>{PAYMENT_METHOD_INFO[p.method].label}</td>
                <td>
                  <span className={`badge ${PAYMENT_STATUS[p.status].badge}`}>
                    {PAYMENT_STATUS[p.status].label}
                  </span>
                </td>
                <td>{p.vendor?.name ?? '—'}</td>
                <td className="td-mono">
                  {p.vendorFee ? formatMoney(p.vendorFee.amount, p.vendorFee.currency) : '—'}
                </td>
                <td className="td-mono">{formatDateTime(p.createdAt)}</td>
              </tr>
            ))}
            {page.data.length === 0 && (
              <tr>
                <td colSpan={7} className="tbl-empty">
                  No payments
                  {filters.mode || filters.status || filters.accountId
                    ? ' match these filters'
                    : ' yet'}
                  .
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {(filters.cursor || page.nextCursor) && (
        <div className="card-foot">
          {filters.cursor && (
            <Link
              className="btn btn-default btn-sm"
              href={href({ ...filters, cursor: undefined })}
              scroll={false}
            >
              ← Newest
            </Link>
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
      {open && <PaymentModal payment={open} refunds={refunds} onClose={() => setOpen(null)} />}
    </Card>
  );
}

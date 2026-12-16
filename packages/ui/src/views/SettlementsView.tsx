'use client';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { SETTLEMENT_STATUSES, formatMoney, type PaymentMode, type SettlementDetail, type SettlementList, type SettlementStatus, type SettlementView } from '@payvo/schemas';
import { api } from '../auth/api';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { billingDate, formatDateTime } from '../components/format';
import { Modal, ModalBody } from '../components/Modal';
import { Card } from '../components/Page';
import { apiPath, type Audience } from './audience';
import { Stat } from './InsightCards';
import { MERCHANT_SETTLEMENT_STATUS, SETTLEMENT_STATUS } from './status';

/** Settlements Finance can still pay: not sent yet, or bounced. */
export const payable = (s: SettlementView) => s.status === 'pending' || s.status === 'failed';

const COPY = {
  admin: {
    toPay: 'To pay',
    toPayNote: (sending: number) => (sending ? `${sending} sending via a provider` : 'Transfers waiting for Finance'),
    owed: 'Owed to merchants',
    owedNote: 'Across pending payouts',
    failedNote: 'Transfer bounced; pay again',
    empty: 'No settlements here. Payouts are created each day for payments two days old.',
  },
  merchant: {
    toPay: 'Scheduled',
    toPayNote: (sending: number) => (sending ? `${sending} on the way to your bank` : 'Paid out daily, two days after payment'),
    owed: 'Owed to you',
    owedNote: 'Across scheduled payouts',
    failedNote: 'Your bank returned it; Payvo pays it again',
    empty: 'No payouts yet. Each day Payvo pays out your payments from two days before, less refunds and vendor fees.',
  },
} as const;

/**
 * The Settlements page body (/settlements in both panels): stats, status filter, payouts table
 * and the detail with its lines. The admin panel adds Pay / Failed actions (`rowActions`) and
 * the bank details for the transfer (`detailExtra`); the merchant app is read only.
 */
export function SettlementsView({
  audience,
  list,
  status,
  mode,
  rowActions,
  detailExtra,
}: {
  audience: Audience;
  list: SettlementList;
  status: SettlementStatus | null;
  mode: PaymentMode;
  rowActions?: (s: SettlementView) => ReactNode;
  detailExtra?: (s: SettlementView) => ReactNode;
}) {
  const [open, setOpen] = useState<SettlementView | null>(null);
  const { stats, data } = list;
  const admin = audience === 'admin';
  const copy = COPY[audience];
  const labels = admin ? SETTLEMENT_STATUS : MERCHANT_SETTLEMENT_STATUS;
  const columns = 8 + (admin ? 1 : 0) + (rowActions ? 1 : 0);
  const href = (s: SettlementStatus | null) => {
    const q = new URLSearchParams();
    if (s) q.set('status', s);
    if (mode === 'test') q.set('mode', 'test');
    return q.size ? `/settlements?${q}` : '/settlements';
  };

  return (
    <>
      <div className="g4">
        <Stat label={copy.toPay} tone="amber" value={stats.pendingCount} change={copy.toPayNote(stats.processingCount)} />
        <Stat
          label={copy.owed}
          tone="violet mono"
          value={stats.pending.length === 0 ? '—' : formatMoney(stats.pending[0]!.net, stats.pending[0]!.currency)}
          change={stats.pending.slice(1).map((p) => formatMoney(p.net, p.currency)).join(' · ') || copy.owedNote}
        />
        <Stat label="Paid (30 days)" tone="green" value={stats.paid30dCount} />
        <Stat label="Failed" tone="red" value={stats.failedCount} change={copy.failedNote} />
      </div>
      <div className="filters" role="group" aria-label="Filter settlements">
        <Link href={href(null)} className={`fbtn${!status ? ' active' : ''}`} aria-current={!status ? 'true' : undefined}>
          All
        </Link>
        {SETTLEMENT_STATUSES.map((s) => (
          <Link key={s} href={href(s)} className={`fbtn${s === status ? ' active' : ''}`} aria-current={s === status ? 'true' : undefined}>
            {labels[s].label}
          </Link>
        ))}
      </div>
      <Card title="Payouts">
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Settlement</th>
                {admin && <th>Merchant</th>}
                <th>Covers up to</th>
                <th>Gross</th>
                <th>Refunds</th>
                <th>Vendor fees</th>
                <th>Net payout</th>
                <th>Bank account</th>
                <th>Status</th>
                {rowActions && <th aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {data.map((s) => (
                <tr key={s.id}>
                  <td className="mono">
                    <button type="button" className="txt-link mono" onClick={() => setOpen(s)}>
                      {s.id}
                    </button>
                    {!admin && <div className="td-sub">{s.account.name} account</div>}
                  </td>
                  {admin && (
                    <td className="td-bold">
                      {s.merchant.legalName}
                      <div className="td-sub">{s.account.name} account</div>
                    </td>
                  )}
                  <td className="td-sub nowrap">{billingDate(s.cutoffDate)}</td>
                  <td className="mono nowrap">{formatMoney(s.gross, s.currency)}</td>
                  <td className="mono nowrap money-neg">{s.refunds ? `−${formatMoney(s.refunds, s.currency)}` : '—'}</td>
                  <td className="mono nowrap money-neg">{s.fees ? `−${formatMoney(s.fees, s.currency)}` : '—'}</td>
                  <td className="td-bold mono nowrap">{formatMoney(s.net, s.currency)}</td>
                  <td className="td-sub">{s.bank ? `${s.bank.bankName} ••${s.bank.last4}` : <span className="badge b-red">No account</span>}</td>
                  <td>
                    <span className={`badge ${labels[s.status].badge}`} title={s.failureReason ?? s.paidReference ?? undefined}>
                      {labels[s.status].label}
                    </span>
                    {s.payout && s.status !== 'pending' && <div className="td-sub">via {s.payout.provider.name}</div>}
                  </td>
                  {rowActions && <td className="td-actions">{rowActions(s)}</td>}
                </tr>
              ))}
              {data.length === 0 && (
                <tr>
                  <td colSpan={columns} className="tbl-empty">
                    {copy.empty}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      {open && <DetailModal audience={audience} settlement={open} extra={detailExtra?.(open)} onClose={() => setOpen(null)} />}
    </>
  );
}

function Breakdown({ s, admin }: { s: SettlementView; admin: boolean }) {
  return (
    <dl className="kv">
      {admin && (
        <>
          <dt>Merchant</dt>
          <dd>{s.merchant.legalName}</dd>
        </>
      )}
      <dt>Account</dt>
      <dd>{s.account.name}</dd>
      <dt>Payments</dt>
      <dd className="mono">
        {formatMoney(s.gross, s.currency)} <span className="td-sub">({s.paymentCount})</span>
      </dd>
      <dt>Refunds</dt>
      <dd className="mono money-neg">
        −{formatMoney(s.refunds, s.currency)} <span className="td-sub">({s.refundCount})</span>
      </dd>
      <dt>Vendor fees (at cost)</dt>
      <dd className="mono money-neg">−{formatMoney(s.fees, s.currency)}</dd>
      <dt>Net payout</dt>
      <dd className="mono violet">{formatMoney(s.net, s.currency)}</dd>
      <dt>Covers</dt>
      <dd>Payments and refunds before {billingDate(s.cutoffDate)} not in an earlier payout</dd>
      {s.payout && (
        <>
          <dt>Sent via</dt>
          <dd>
            {s.payout.provider.name} · {formatDateTime(s.payout.sentAt)}
            {s.payout.reference && <span className="mono td-sub"> · {s.payout.reference}</span>}
          </dd>
        </>
      )}
      {s.paidAt && (
        <>
          <dt>Paid</dt>
          <dd>
            {billingDate(s.paidAt)} · <span className="mono">{s.paidReference}</span>
          </dd>
        </>
      )}
      {s.failureReason && (
        <>
          <dt>Failed</dt>
          <dd>{s.failureReason}</dd>
        </>
      )}
    </dl>
  );
}

function DetailModal({ audience, settlement: s, extra, onClose }: { audience: Audience; settlement: SettlementView; extra?: ReactNode; onClose: () => void }) {
  const [detail, setDetail] = useState<SettlementDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api<SettlementDetail>('GET', apiPath(audience, `/settlements/${encodeURIComponent(s.id)}`)).then((res) =>
      res.ok ? setDetail(res.data) : setError(res.error.message),
    );
  }, [audience, s.id]);

  return (
    <Modal title={formatMoney(s.net, s.currency)} subtitle={s.id} onClose={onClose} wide footer={<Button onClick={onClose}>Done</Button>}>
      <ModalBody>
        <Breakdown s={s} admin={audience === 'admin'} />
        {extra}
        <h3 className="legend">Lines</h3>
        {error && <Alert tone="err">{error}</Alert>}
        {!detail && !error && <div className="td-sub">Loading…</div>}
        {detail && (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Payment</th>
                  <th>Reference</th>
                  <th>Amount</th>
                  <th>Vendor fee</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {detail.lines.map((l) => (
                  <tr key={`${l.type}:${l.id}`}>
                    <td>
                      <span className={`badge ${l.type === 'payment' ? 'b-green' : 'b-red'}`}>{l.type === 'payment' ? 'Payment' : 'Refund'}</span>
                    </td>
                    <td className="mono td-sub">{l.paymentId}</td>
                    <td className="mono">{l.reference}</td>
                    <td className={`mono nowrap${l.amount < 0 ? ' money-neg' : ''}`}>
                      {l.amount < 0 ? `−${formatMoney(-l.amount, s.currency)}` : formatMoney(l.amount, s.currency)}
                    </td>
                    <td className="mono nowrap">{l.fee ? formatMoney(l.fee, s.currency) : '—'}</td>
                    <td className="td-sub nowrap">{formatDateTime(l.date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ModalBody>
    </Modal>
  );
}

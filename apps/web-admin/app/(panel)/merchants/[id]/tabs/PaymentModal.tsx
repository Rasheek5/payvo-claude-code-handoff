'use client';
import { useEffect, useState } from 'react';
import {
  COUNTRY_FLAGS,
  PAYMENT_METHOD_INFO,
  type AdminPaymentDetail,
  type AdminPaymentView,
} from '@payvo/schemas';
import { Alert, Button, Modal, ModalBody, formatDateTime } from '@payvo/ui';
import { api } from '@payvo/ui/auth';
import { PAYMENT_STATUS, formatMoney } from '@/lib/payments-format';

const OUTCOME: Record<
  AdminPaymentDetail['attempts'][number]['outcome'],
  { label: string; badge: string }
> = {
  created: { label: 'Accepted', badge: 'b-green' },
  retryable_error: { label: 'Unavailable → next', badge: 'b-amber' },
  rejected: { label: 'Rejected', badge: 'b-red' },
};

/** Payment detail: the row's data right away, routing attempts once loaded. */
export function PaymentModal({
  payment: p,
  onClose,
}: {
  payment: AdminPaymentView;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<AdminPaymentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void api<AdminPaymentDetail>('GET', `/admin/payments/${encodeURIComponent(p.id)}`).then(
      (res) => {
        if (!live) return;
        if (res.ok) setDetail(res.data);
        else setError(res.error.message);
      },
    );
    return () => {
      live = false;
    };
  }, [p.id]);

  const fee = p.vendorFee;
  return (
    <Modal
      title={formatMoney(p.amount, p.currency)}
      subtitle={p.id}
      onClose={onClose}
      wide
      footer={<Button onClick={onClose}>Done</Button>}
    >
      <ModalBody>
        <dl className="kv">
          <dt>Status</dt>
          <dd>
            <span className={`badge ${PAYMENT_STATUS[p.status].badge}`}>
              {PAYMENT_STATUS[p.status].label}
            </span>
            {p.failure && (
              <span className="td-sub">
                {' '}
                &nbsp;{p.failure.message} ({p.failure.code})
              </span>
            )}
          </dd>
          <dt>Mode</dt>
          <dd>{p.mode === 'live' ? 'Live' : 'Test'}</dd>
          <dt>Reference</dt>
          <dd className="mono">{p.reference}</dd>
          <dt>Method</dt>
          <dd>
            {COUNTRY_FLAGS[p.country]} {PAYMENT_METHOD_INFO[p.method].label}
          </dd>
          <dt>Vendor</dt>
          <dd>
            {p.vendor?.name ?? '—'}
            {p.vendorReference && <span className="mono td-sub"> &nbsp;{p.vendorReference}</span>}
          </dd>
          <dt>Vendor fee</dt>
          <dd className="mono">
            {fee ? (
              <>
                {formatMoney(fee.amount, fee.currency)}{' '}
                <span className="td-sub">
                  ({fee.rate}% + {formatMoney(fee.fixed, fee.fixedCurrency)})
                </span>
              </>
            ) : (
              '—'
            )}
          </dd>
          {p.customerEmail && (
            <>
              <dt>Customer</dt>
              <dd>{p.customerEmail}</dd>
            </>
          )}
          {Object.keys(p.metadata).length > 0 && (
            <>
              <dt>Metadata</dt>
              <dd className="mono">{JSON.stringify(p.metadata)}</dd>
            </>
          )}
          <dt>Created</dt>
          <dd className="mono">{formatDateTime(p.createdAt)}</dd>
        </dl>

        <h3 className="legend">Routing attempts</h3>
        {error && <Alert tone="err">{error}</Alert>}
        {!detail && !error && <div className="td-sub">Loading…</div>}
        {detail && detail.attempts.length === 0 && (
          <div className="td-sub">No vendor was contacted.</div>
        )}
        {detail && detail.attempts.length > 0 && (
          <ol className="attempts">
            {detail.attempts.map((a, i) => (
              <li key={i}>
                <strong>{a.vendorName}</strong>
                <span className={`badge ${OUTCOME[a.outcome].badge}`}>
                  {OUTCOME[a.outcome].label}
                </span>
                {a.error && <span>{a.error}</span>}
                <span className="td-sub mono">
                  {a.httpStatus ?? '—'} · {a.latencyMs === null ? '—' : `${a.latencyMs} ms`}
                </span>
              </li>
            ))}
          </ol>
        )}
      </ModalBody>
    </Modal>
  );
}

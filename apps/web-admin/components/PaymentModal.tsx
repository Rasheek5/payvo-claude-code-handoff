'use client';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  COUNTRY_FLAGS,
  PAYMENT_METHOD_INFO,
  REFUND_REASONS,
  REFUND_REASON_LABELS,
  type AdminPaymentDetail,
  type AdminPaymentView,
  type AdminRefundInput,
  type AdminRefundPage,
  type AdminRefundView,
  type RefundReason,
} from '@payvo/schemas';
import {
  Alert,
  Button,
  Modal,
  ModalBody,
  SelectField,
  TextAreaField,
  TextField,
  formatDateTime,
} from '@payvo/ui';
import { api, fieldErrors } from '@payvo/ui/auth';
import { parseAmount, toInput } from '@/lib/billing-format';
import { riskColour } from '@/lib/insights-format';
import { PAYMENT_STATUS, formatMoney } from '@/lib/payments-format';
import { REFUND_STATUS } from '@/lib/money-ops-format';
import { useApiAction } from '@/lib/use-api-action';

const OUTCOME: Record<
  AdminPaymentDetail['attempts'][number]['outcome'],
  { label: string; badge: string }
> = {
  created: { label: 'Accepted', badge: 'b-green' },
  retryable_error: { label: 'Unavailable → next', badge: 'b-amber' },
  rejected: { label: 'Rejected', badge: 'b-red' },
};

/** What the signed-in admin may do with refunds (Refunds module permission). */
export type RefundAccess = 'none' | 'view' | 'edit';

/**
 * Payment detail: the row's data right away, then routing attempts, risk and refunds once
 * loaded. Staff with Refunds edit access refund here (owner decision: no approval step).
 */
export function PaymentModal({
  payment: row,
  refunds: access = 'none',
  onClose,
}: {
  payment: AdminPaymentView;
  refunds?: RefundAccess;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<AdminPaymentDetail | null>(null);
  const [refunds, setRefunds] = useState<AdminRefundView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refunding, setRefunding] = useState(false);
  const id = encodeURIComponent(row.id);

  const load = useCallback(async () => {
    const [d, r] = await Promise.all([
      api<AdminPaymentDetail>('GET', `/admin/payments/${id}`),
      access === 'none'
        ? Promise.resolve(null)
        : api<AdminRefundPage>('GET', `/admin/refunds?paymentId=${id}&limit=100`),
    ]);
    if (d.ok) setDetail(d.data);
    else setError(d.error.message);
    if (r?.ok) setRefunds(r.data.data);
  }, [id, access]);

  useEffect(() => {
    void load();
  }, [load]);

  const p = detail ?? row;
  const fee = p.vendorFee;
  const refundable = p.status === 'succeeded' ? p.amount - p.amountRefunded : 0;

  return (
    <Modal
      title={formatMoney(p.amount, p.currency)}
      subtitle={p.id}
      onClose={onClose}
      wide
      footer={
        <>
          {access === 'edit' && refundable > 0 && !refunding && (
            <Button variant="default" onClick={() => setRefunding(true)}>
              ↩ Refund
            </Button>
          )}
          <Button onClick={onClose}>Done</Button>
        </>
      }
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
          <dt>Merchant</dt>
          <dd>{p.merchant.legalName}</dd>
          <dt>Account</dt>
          <dd>{p.account.name}</dd>
          <dt>Reference</dt>
          <dd className="mono">{p.reference}</dd>
          <dt>Method</dt>
          <dd>
            {COUNTRY_FLAGS[p.country]} {PAYMENT_METHOD_INFO[p.method].label}
            {p.mandateId && <span className="mono td-sub"> &nbsp;mandate {p.mandateId}</span>}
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
          {p.amountRefunded > 0 && (
            <>
              <dt>Refunded</dt>
              <dd className="mono">{formatMoney(p.amountRefunded, p.currency)}</dd>
            </>
          )}
          {p.settlementId && (
            <>
              <dt>Settlement</dt>
              <dd className="mono">{p.settlementId}</dd>
            </>
          )}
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

        {p.risk && <RiskSection risk={p.risk} />}

        {refunding && (
          <RefundForm
            payment={p}
            refundable={refundable}
            onCancel={() => setRefunding(false)}
            onDone={() => {
              setRefunding(false);
              void load();
            }}
          />
        )}

        {refunds && refunds.length > 0 && (
          <>
            <h3 className="legend">Refunds</h3>
            <ol className="attempts">
              {refunds.map((r) => (
                <li key={r.id}>
                  <strong className="mono">{formatMoney(r.amount, r.currency)}</strong>
                  <span className={`badge ${REFUND_STATUS[r.status].badge}`}>
                    {REFUND_STATUS[r.status].label}
                  </span>
                  <span>
                    {REFUND_REASON_LABELS[r.reason]} · {r.initiatedBy.name}
                    {r.failure && ` · ${r.failure.message}`}
                  </span>
                  <span className="td-sub mono">{formatDateTime(r.createdAt)}</span>
                </li>
              ))}
            </ol>
          </>
        )}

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

function RiskSection({ risk }: { risk: NonNullable<AdminPaymentView['risk']> }) {
  const review = risk.review;
  return (
    <>
      <h3 className="legend">Risk</h3>
      <dl className="kv">
        <dt>Score</dt>
        <dd>
          <div className="risk-row" style={{ marginTop: 0 }}>
            <div className="risk-track">
              <div
                className="risk-fill"
                style={{ width: `${risk.score}%`, background: riskColour(risk.score) }}
              />
            </div>
            <span className="risk-score" style={{ color: riskColour(risk.score) }}>
              {risk.score}
            </span>
            <span className="td-sub">
              {risk.action === 'block' ? 'Blocked' : 'Held for review'}
            </span>
          </div>
        </dd>
        <dt>Matched rules</dt>
        <dd>{risk.rules.map((r) => r.name).join(', ')}</dd>
        <dt>Customer</dt>
        <dd>{risk.newCustomer ? 'New customer' : 'Known customer'}</dd>
        {review && review.status !== 'pending' && (
          <>
            <dt>Review</dt>
            <dd>
              {review.status === 'approved' ? 'Approved' : 'Declined'}
              {review.by && ` by ${review.by}`}
              {review.at && ` · ${formatDateTime(review.at)}`}
              {review.note && <div className="td-sub">“{review.note}”</div>}
            </dd>
          </>
        )}
      </dl>
    </>
  );
}

function RefundForm({
  payment: p,
  refundable,
  onCancel,
  onDone,
}: {
  payment: AdminPaymentView;
  refundable: number;
  onCancel: () => void;
  onDone: () => void;
}) {
  const run = useApiAction();
  const [amount, setAmount] = useState(toInput(refundable, p.currency));
  const [reason, setReason] = useState<RefundReason>('requested_by_customer');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const minor = parseAmount(amount, p.currency);
    if (minor === null || Number.isNaN(minor) || minor <= 0) {
      return setErrors({ amount: 'Enter an amount' });
    }
    if (minor > refundable) {
      return setErrors({ amount: `At most ${formatMoney(refundable, p.currency)}` });
    }
    setBusy(true);
    setErrors({});
    setFormError(null);
    const body: AdminRefundInput = { amount: minor, reason, ...(note.trim() ? { note } : {}) };
    const res = await run('POST', `/admin/payments/${encodeURIComponent(p.id)}/refunds`, body);
    setBusy(false);
    if (res.ok) return onDone();
    if (res.error.code === 'VALIDATION_FAILED') setErrors(fieldErrors(res.error));
    else setFormError(res.error.message);
  }

  return (
    <form className="inline-form" onSubmit={(e) => void submit(e)} noValidate>
      <h3 className="legend">Refund</h3>
      <div className="field-row">
        <TextField
          label={`Amount (${p.currency}) *`}
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          error={errors.amount}
          hint={`Up to ${formatMoney(refundable, p.currency)}`}
        />
        <SelectField
          label="Reason *"
          value={reason}
          onChange={(e) => setReason(e.target.value as RefundReason)}
        >
          {REFUND_REASONS.map((r) => (
            <option key={r} value={r}>
              {REFUND_REASON_LABELS[r]}
            </option>
          ))}
        </SelectField>
      </div>
      <TextAreaField
        label="Note"
        rows={2}
        maxLength={500}
        placeholder="Visible to Payvo staff only"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        error={errors.note}
      />
      <div className="modal-note">
        The refund goes to {p.vendor?.name ?? 'the vendor'} straight away and can&apos;t be undone.
        It is taken off the merchant&apos;s next payout, and the merchant gets refund webhooks.
      </div>
      {formError && <Alert tone="err">{formError}</Alert>}
      <div className="ph-actions" style={{ justifyContent: 'flex-end' }}>
        <Button variant="default" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" variant="danger" loading={busy}>
          Refund {amount ? `${p.currency} ${amount}` : ''}
        </Button>
      </div>
    </form>
  );
}

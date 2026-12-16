'use client';
import Link from 'next/link';
import { useState, type ComponentType, type FormEvent } from 'react';
import {
  COUNTRY_FLAGS,
  HIGH_RISK_SCORE,
  PAYMENT_METHOD_INFO,
  formatMoney,
  type AdminPaymentView,
  type RiskDecision,
  type RiskQueue,
  type RiskQueueFilter,
} from '@payvo/schemas';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { TextAreaField } from '../components/Field';
import { formatRelative } from '../components/format';
import { useToast } from '../components/hooks';
import { Modal, ModalBody } from '../components/Modal';
import { Toast } from '../components/Toast';
import { apiPath, type Audience } from './audience';
import { riskColour } from './insights-format';
import { useApiAction } from './use-api-action';

const FILTERS: { value: RiskQueueFilter; label: string }[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'high_risk', label: 'High Risk' },
  { value: 'approved', label: '✓ Approved' },
  { value: 'declined', label: '✕ Declined' },
];

type Decision = RiskDecision['decision'];

/** Where each filter lives: a tab of admin Confirmations, the whole merchant Confirmations page. */
const hrefFor = (audience: Audience, f: RiskQueueFilter) => {
  const base = audience === 'admin' ? '/confirmations?tab=payments' : '/confirmations';
  if (f === 'pending') return base;
  return `${base}${base.includes('?') ? '&' : '?'}filter=${f}`;
};

/**
 * Held payments (payvo-admin-v3 #panel-confirmations conf-cards): payments a risk rule held
 * before reaching a vendor (owner decision 2026-12-13). Approving sends the payment on to its
 * vendor, declining fails it. Staff see every merchant's and decide both ways; a merchant sees
 * its own and may only decline (the API enforces this). `PaymentDetail` adds a Review button.
 */
export function PaymentReviewsView({
  audience,
  queue,
  filter,
  editable,
  PaymentDetail,
}: {
  audience: Audience;
  queue: RiskQueue;
  filter: RiskQueueFilter;
  editable: boolean;
  PaymentDetail?: ComponentType<{ payment: AdminPaymentView; onClose: () => void }>;
}) {
  const admin = audience === 'admin';
  const [deciding, setDeciding] = useState<{ payment: AdminPaymentView; decision: Decision } | null>(
    null,
  );
  const [viewing, setViewing] = useState<AdminPaymentView | null>(null);
  const [toast, showToast] = useToast();
  const { stats, data } = queue;

  return (
    <>
      <div className="g4">
        <div className="sc">
          <div className="sc-label">Pending</div>
          <div className="sc-val amber">{stats.pending}</div>
        </div>
        <div className="sc">
          <div className="sc-label">High Risk</div>
          <div className="sc-val red">{stats.highRisk}</div>
        </div>
        <div className="sc">
          <div className="sc-label">Approved Today</div>
          <div className="sc-val green">{stats.approvedToday}</div>
        </div>
        <div className="sc">
          <div className="sc-label">Declined Today</div>
          <div className="sc-val red">{stats.declinedToday}</div>
        </div>
      </div>
      <div className="filters" role="group" aria-label="Filter payments">
        {FILTERS.map((f) => (
          <Link
            key={f.value}
            href={hrefFor(audience, f.value)}
            className={`fbtn${f.value === filter ? ' active' : ''}`}
            aria-current={f.value === filter ? 'true' : undefined}
          >
            {f.label}
            {f.value === 'pending' && ` (${stats.pending})`}
            {f.value === 'high_risk' && ` (${stats.highRisk})`}
          </Link>
        ))}
      </div>

      {data.length === 0 ? (
        <div className="conf-empty">
          {filter === 'pending' || filter === 'high_risk'
            ? 'No payments waiting for review.'
            : 'No payments here yet.'}
        </div>
      ) : (
        data.map((p) => (
          <ReviewCard
            key={p.id}
            payment={p}
            admin={admin}
            editable={editable && p.risk?.review?.status === 'pending'}
            onDecide={(decision) => setDeciding({ payment: p, decision })}
            onView={PaymentDetail && (() => setViewing(p))}
          />
        ))
      )}

      {deciding && (
        <DecisionModal
          audience={audience}
          payment={deciding.payment}
          decision={deciding.decision}
          onClose={() => setDeciding(null)}
          onDone={(message) => {
            setDeciding(null);
            showToast(message);
          }}
        />
      )}
      {viewing && PaymentDetail && <PaymentDetail payment={viewing} onClose={() => setViewing(null)} />}
      <Toast message={toast} />
    </>
  );
}

function ReviewCard({
  payment: p,
  admin,
  editable,
  onDecide,
  onView,
}: {
  payment: AdminPaymentView;
  admin: boolean;
  editable: boolean;
  onDecide: (d: Decision) => void;
  onView?: () => void;
}) {
  const risk = p.risk!;
  const high = risk.score >= HIGH_RISK_SCORE;
  const review = risk.review;
  const detail = [
    `${COUNTRY_FLAGS[p.country]} ${PAYMENT_METHOD_INFO[p.method].label}`,
    p.customerEmail ?? 'No customer email',
    risk.newCustomer ? 'New customer' : 'Known customer',
    risk.rules.map((r) => r.name).join(', '),
    formatRelative(p.createdAt),
  ].join(' · ');

  return (
    <div className={`conf-card${high ? ' hi-risk' : ''}`}>
      <div style={{ minWidth: 110 }}>
        <div className={`conf-amt${high ? ' danger' : ''}`}>{formatMoney(p.amount, p.currency)}</div>
        <div className="conf-amt-sub">{p.mode === 'test' ? 'Test mode' : p.reference}</div>
      </div>
      <div className="conf-meta">
        <div className="conf-merch">
          {admin ? p.merchant.legalName : p.reference}
          {high && (
            <span className="badge b-red" style={{ fontSize: 10 }}>
              High Risk
            </span>
          )}
          {review && review.status !== 'pending' && (
            <span className={`badge ${review.status === 'approved' ? 'b-green' : 'b-red'}`}>
              {review.status === 'approved' ? 'Approved' : 'Declined'}
              {review.by ? ` by ${review.by}` : ''}
            </span>
          )}
        </div>
        <div className="conf-detail">{detail}</div>
        <div className="risk-row">
          <span className="risk-label">Risk score</span>
          <div className="risk-track">
            <div
              className="risk-fill"
              style={{ width: `${risk.score}%`, background: riskColour(risk.score) }}
            />
          </div>
          <span className="risk-score" style={{ color: riskColour(risk.score) }}>
            {risk.score}
          </span>
        </div>
      </div>
      <div className="conf-actions">
        {editable && (
          <Button size="sm" variant="danger-soft" onClick={() => onDecide('decline')}>
            ✕ Decline
          </Button>
        )}
        {onView && (
          <Button size="sm" variant="default" onClick={onView}>
            🔍 Review
          </Button>
        )}
        {editable && admin && (
          <Button size="sm" variant="success-soft" onClick={() => onDecide('approve')}>
            ✓ Approve
          </Button>
        )}
      </div>
    </div>
  );
}

function DecisionModal({
  audience,
  payment: p,
  decision,
  onClose,
  onDone,
}: {
  audience: Audience;
  payment: AdminPaymentView;
  decision: Decision;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const run = useApiAction();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const approve = decision === 'approve';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body: RiskDecision = { decision, ...(note.trim() ? { note } : {}) };
    const res = await run<AdminPaymentView>(
      'POST',
      apiPath(audience, `/risk-reviews/${encodeURIComponent(p.id)}`),
      body,
    );
    setBusy(false);
    if (!res.ok) return setError(res.error.message);
    onDone(
      approve
        ? `Approved · sent to ${res.data.vendor?.name ?? 'the vendor'}`
        : 'Declined · the payment failed',
    );
  }

  return (
    <Modal
      title={approve ? 'Approve this payment?' : 'Decline this payment?'}
      subtitle={`${p.merchant.legalName} · ${formatMoney(p.amount, p.currency)}`}
      onClose={onClose}
      dismissible={!busy}
    >
      <form onSubmit={(e) => void submit(e)} noValidate>
        <ModalBody>
          <TextAreaField
            label="Note"
            placeholder={approve ? 'e.g. Called the customer to confirm' : 'e.g. Card testing pattern'}
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="modal-note">
            {approve
              ? 'The payment goes to its vendor now and the customer can complete it.'
              : audience === 'admin'
                ? 'The payment fails with “This payment was declined.” The merchant gets a payment.failed webhook.'
                : 'The payment fails with “This payment was declined.” You get a payment.failed webhook.'}
          </div>
          {error && <Alert tone="err">{error}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant={approve ? 'primary' : 'danger'} loading={busy}>
            {approve ? 'Approve Payment' : 'Decline Payment'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

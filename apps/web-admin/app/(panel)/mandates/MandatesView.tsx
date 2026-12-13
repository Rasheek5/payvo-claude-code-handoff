'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import {
  MANDATE_FREQUENCY_LABELS,
  MANDATE_STATUSES,
  PAYMENT_METHOD_INFO,
  type AdminMandateList,
  type AdminMandateView,
  type MandateStatus,
  type PaymentMode,
} from '@payvo/schemas';
import {
  Alert,
  Button,
  Card,
  Modal,
  ModalBody,
  TextAreaField,
  Toast,
  formatDate,
  useToast,
} from '@payvo/ui';
import { MANDATE_STATUS } from '@/lib/money-ops-format';
import { formatMoney } from '@/lib/payments-format';
import { useApiAction } from '@/lib/use-api-action';

export function MandatesView({
  list,
  status,
  mode,
  editable,
}: {
  list: AdminMandateList;
  status: MandateStatus | null;
  mode: PaymentMode;
  editable: boolean;
}) {
  const [canceling, setCanceling] = useState<AdminMandateView | null>(null);
  const [toast, showToast] = useToast();
  const { stats, data } = list;
  const href = (s: MandateStatus | null) => {
    const q = new URLSearchParams();
    if (s) q.set('status', s);
    if (mode === 'test') q.set('mode', 'test');
    return q.size ? `/mandates?${q}` : '/mandates';
  };

  return (
    <>
      <div className="g4">
        <div className="sc">
          <div className="sc-label">Active</div>
          <div className="sc-val green">{stats.active}</div>
        </div>
        <div className="sc">
          <div className="sc-label">Awaiting customer</div>
          <div className="sc-val amber">{stats.pending}</div>
          <div className="sc-change flat">Lapse after 7 days</div>
        </div>
        <div className="sc">
          <div className="sc-label">Charges this month</div>
          <div className="sc-val violet">{stats.chargesThisMonth}</div>
        </div>
        <div className="sc">
          <div className="sc-label">Failed charges this month</div>
          <div className="sc-val red">{stats.failedThisMonth}</div>
        </div>
      </div>
      <div className="filters" role="group" aria-label="Filter mandates">
        <Link href={href(null)} className={`fbtn${!status ? ' active' : ''}`} aria-current={!status ? 'true' : undefined}>
          All
        </Link>
        {MANDATE_STATUSES.map((s) => (
          <Link key={s} href={href(s)} className={`fbtn${s === status ? ' active' : ''}`} aria-current={s === status ? 'true' : undefined}>
            {MANDATE_STATUS[s].label}
          </Link>
        ))}
      </div>
      <Card title="Mandates">
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Mandate</th>
                <th>Merchant</th>
                <th>Customer</th>
                <th>Method</th>
                <th>Limit</th>
                <th>Charged</th>
                <th>Valid until</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {data.map((m) => (
                <tr key={m.id}>
                  <td className="mono">
                    {m.id}
                    <div className="td-sub">{m.reference}</div>
                  </td>
                  <td className="td-bold">
                    {m.merchant.legalName}
                    <div className="td-sub">{m.account.name} account</div>
                  </td>
                  <td className="td-sub">
                    {m.customerName ?? m.customerEmail}
                    {m.customerName && <div>{m.customerEmail}</div>}
                  </td>
                  <td>
                    <span className="mpill">{m.method}</span>{' '}
                    <span className="td-sub">
                      {PAYMENT_METHOD_INFO[m.method].label}
                      {m.bank && ` · ${m.bank}`}
                    </span>
                  </td>
                  <td className="mono nowrap">
                    {formatMoney(m.maxAmount, m.currency)}
                    <div className="td-sub">{MANDATE_FREQUENCY_LABELS[m.frequency]}</div>
                  </td>
                  <td className="mono nowrap">
                    {formatMoney(m.charges.succeededAmount, m.currency)}
                    <div className="td-sub">
                      {m.charges.count} charge{m.charges.count === 1 ? '' : 's'}
                      {m.charges.lastChargedAt && ` · last ${formatDate(m.charges.lastChargedAt)}`}
                    </div>
                  </td>
                  <td className="td-sub nowrap">{m.validUntil ? formatDate(m.validUntil) : 'Until canceled'}</td>
                  <td>
                    <span className={`badge ${MANDATE_STATUS[m.status].badge}`} title={m.failure?.message}>
                      {MANDATE_STATUS[m.status].label}
                    </span>
                  </td>
                  <td className="td-actions">
                    {editable && (m.status === 'active' || m.status === 'pending') && (
                      <Button size="sm" variant="danger-soft" onClick={() => setCanceling(m)}>
                        Cancel
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {data.length === 0 && (
                <tr>
                  <td colSpan={9} className="tbl-empty">
                    No mandates here. Merchants create them with POST /v1/mandates.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      {canceling && (
        <CancelModal
          mandate={canceling}
          onClose={() => setCanceling(null)}
          onDone={() => {
            setCanceling(null);
            showToast(`${canceling.id} canceled`);
          }}
        />
      )}
      <Toast message={toast} />
    </>
  );
}

function CancelModal({ mandate: m, onClose, onDone }: { mandate: AdminMandateView; onClose: () => void; onDone: () => void }) {
  const run = useApiAction();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await run('POST', `/admin/mandates/${encodeURIComponent(m.id)}/cancel`, reason.trim() ? { reason } : {});
    setBusy(false);
    if (res.ok) onDone();
    else setError(res.error.message);
  }

  return (
    <Modal title={`Cancel ${m.id}?`} subtitle={`${m.merchant.legalName} · ${m.customerEmail}`} onClose={onClose} dismissible={!busy}>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <ModalBody>
          <TextAreaField
            label="Reason"
            placeholder="e.g. Customer asked their bank to stop the debit"
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="modal-note">
            The merchant can no longer charge this mandate and gets a mandate.canceled webhook. To collect again they
            need a new authorisation from the customer.
          </div>
          {error && <Alert tone="err">{error}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Keep
          </Button>
          <Button type="submit" variant="danger" loading={busy}>
            Cancel Mandate
          </Button>
        </div>
      </form>
    </Modal>
  );
}

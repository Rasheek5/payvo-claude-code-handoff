'use client';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import {
  SETTLEMENT_STATUSES,
  type MarkSettlementPaid,
  type PaymentMode,
  type PayoutProviderList,
  type SettlementBankDetails,
  type SettlementDetail,
  type SettlementList,
  type SettlementStatus,
  type SettlementView,
} from '@payvo/schemas';
import {
  Alert,
  Button,
  Card,
  CopyButton,
  Modal,
  ModalBody,
  TextAreaField,
  TextField,
  Toast,
  formatDateTime,
  useToast,
} from '@payvo/ui';
import { api, fieldErrors } from '@payvo/ui/auth';
import { billingDate, todayIso } from '@/lib/billing-format';
import { SETTLEMENT_STATUS, defaultProviderId, providersFor } from '@/lib/money-ops-format';
import { formatMoney } from '@/lib/payments-format';
import { useApiAction } from '@/lib/use-api-action';

type Acting = { kind: 'detail' | 'pay' | 'failed'; settlement: SettlementView } | null;

/** Settlements Finance can still pay: not sent yet, or bounced. */
const payable = (s: SettlementView) => s.status === 'pending' || s.status === 'failed';

export function SettlementsView({
  list,
  providers,
  status,
  mode,
  editable,
}: {
  list: SettlementList;
  providers: PayoutProviderList;
  status: SettlementStatus | null;
  mode: PaymentMode;
  editable: boolean;
}) {
  const [acting, setActing] = useState<Acting>(null);
  const [toast, showToast] = useToast();
  const { stats, data } = list;
  const href = (s: SettlementStatus | null) => {
    const q = new URLSearchParams();
    if (s) q.set('status', s);
    if (mode === 'test') q.set('mode', 'test');
    return q.size ? `/settlements?${q}` : '/settlements';
  };
  const close = () => setActing(null);

  return (
    <>
      <div className="g4">
        <div className="sc">
          <div className="sc-label">To pay</div>
          <div className="sc-val amber">{stats.pendingCount}</div>
          <div className="sc-change flat">{stats.processingCount ? `${stats.processingCount} sending via a provider` : 'Transfers waiting for Finance'}</div>
        </div>
        <div className="sc">
          <div className="sc-label">Owed to merchants</div>
          <div className="sc-val violet mono">
            {stats.pending.length === 0 ? '—' : formatMoney(stats.pending[0]!.net, stats.pending[0]!.currency)}
          </div>
          <div className="sc-change flat">
            {stats.pending.slice(1).map((p) => formatMoney(p.net, p.currency)).join(' · ') || 'Across pending payouts'}
          </div>
        </div>
        <div className="sc">
          <div className="sc-label">Paid (30 days)</div>
          <div className="sc-val green">{stats.paid30dCount}</div>
        </div>
        <div className="sc">
          <div className="sc-label">Failed</div>
          <div className="sc-val red">{stats.failedCount}</div>
          <div className="sc-change flat">Transfer bounced; pay again</div>
        </div>
      </div>
      <div className="filters" role="group" aria-label="Filter settlements">
        <Link href={href(null)} className={`fbtn${!status ? ' active' : ''}`} aria-current={!status ? 'true' : undefined}>
          All
        </Link>
        {SETTLEMENT_STATUSES.map((s) => (
          <Link key={s} href={href(s)} className={`fbtn${s === status ? ' active' : ''}`} aria-current={s === status ? 'true' : undefined}>
            {SETTLEMENT_STATUS[s].label}
          </Link>
        ))}
      </div>
      <Card title="Payouts">
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Settlement</th>
                <th>Merchant</th>
                <th>Covers up to</th>
                <th>Gross</th>
                <th>Refunds</th>
                <th>Vendor fees</th>
                <th>Net payout</th>
                <th>Bank account</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {data.map((s) => (
                <tr key={s.id}>
                  <td className="mono">
                    <button type="button" className="txt-link mono" onClick={() => setActing({ kind: 'detail', settlement: s })}>
                      {s.id}
                    </button>
                  </td>
                  <td className="td-bold">
                    {s.merchant.legalName}
                    <div className="td-sub">{s.account.name} account</div>
                  </td>
                  <td className="td-sub nowrap">{billingDate(s.cutoffDate)}</td>
                  <td className="mono nowrap">{formatMoney(s.gross, s.currency)}</td>
                  <td className="mono nowrap money-neg">{s.refunds ? `−${formatMoney(s.refunds, s.currency)}` : '—'}</td>
                  <td className="mono nowrap money-neg">{s.fees ? `−${formatMoney(s.fees, s.currency)}` : '—'}</td>
                  <td className="td-bold mono nowrap">{formatMoney(s.net, s.currency)}</td>
                  <td className="td-sub">{s.bank ? `${s.bank.bankName} ••${s.bank.last4}` : <span className="badge b-red">No account</span>}</td>
                  <td>
                    <span className={`badge ${SETTLEMENT_STATUS[s.status].badge}`} title={s.failureReason ?? s.paidReference ?? undefined}>
                      {SETTLEMENT_STATUS[s.status].label}
                    </span>
                    {s.payout && s.status !== 'pending' && <div className="td-sub">via {s.payout.provider.name}</div>}
                  </td>
                  <td className="td-actions">
                    {editable && payable(s) && (
                      <>
                        <Button size="sm" variant="success-soft" onClick={() => setActing({ kind: 'pay', settlement: s })}>
                          Pay
                        </Button>
                        {s.status === 'pending' && (
                          <Button size="sm" variant="danger-soft" onClick={() => setActing({ kind: 'failed', settlement: s })}>
                            Failed
                          </Button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
              {data.length === 0 && (
                <tr>
                  <td colSpan={10} className="tbl-empty">
                    No settlements here. Payouts are created each day for payments two days old.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {acting?.kind === 'detail' && <DetailModal settlement={acting.settlement} editable={editable} onClose={close} />}
      {acting?.kind === 'pay' && (
        <PayModal
          settlement={acting.settlement}
          providers={providers}
          onClose={close}
          onDone={(message) => {
            close();
            showToast(message);
          }}
        />
      )}
      {acting?.kind === 'failed' && (
        <MarkFailedModal
          settlement={acting.settlement}
          onClose={close}
          onDone={() => {
            close();
            showToast(`${acting.settlement.id} marked failed`);
          }}
        />
      )}
      <Toast message={toast} />
    </>
  );
}

/** Full account details for the transfer; each reveal is audited. Finance (edit) only. */
function BankDetails({ settlement }: { settlement: SettlementView }) {
  const [details, setDetails] = useState<SettlementBankDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function reveal() {
    setBusy(true);
    const res = await api<SettlementBankDetails>('GET', `/admin/settlements/${encodeURIComponent(settlement.id)}/bank-details`);
    setBusy(false);
    if (res.ok) setDetails(res.data);
    else setError(res.error.message);
  }

  if (!settlement.bank) {
    return <Alert tone="err">The merchant has no bank account on file for {settlement.currency}. Ask them to add one before paying.</Alert>;
  }
  return (
    <div className="bank-box">
      {details ? (
        <dl className="kv">
          <dt>Account holder</dt>
          <dd>{details.holderName}</dd>
          <dt>Bank</dt>
          <dd>{details.bankName}</dd>
          <dt>Account number</dt>
          <dd className="mono">
            {details.accountNumber} <CopyButton value={details.accountNumber} label="Copy" />
          </dd>
          <dt>SWIFT / BIC</dt>
          <dd className="mono">{details.swift}</dd>
          {details.branchCode && (
            <>
              <dt>Branch code</dt>
              <dd className="mono">{details.branchCode}</dd>
            </>
          )}
          {details.iban && (
            <>
              <dt>IBAN</dt>
              <dd className="mono">{details.iban}</dd>
            </>
          )}
        </dl>
      ) : (
        <div className="ph-actions" style={{ justifyContent: 'space-between' }}>
          <span>
            {settlement.bank.holderName} · {settlement.bank.bankName} ••{settlement.bank.last4}
          </span>
          <Button size="sm" variant="default" loading={busy} onClick={() => void reveal()}>
            Show account details
          </Button>
        </div>
      )}
      {error && <Alert tone="err">{error}</Alert>}
    </div>
  );
}

function Breakdown({ s }: { s: SettlementView }) {
  return (
    <dl className="kv">
      <dt>Merchant</dt>
      <dd>{s.merchant.legalName}</dd>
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

function DetailModal({ settlement: s, editable, onClose }: { settlement: SettlementView; editable: boolean; onClose: () => void }) {
  const [detail, setDetail] = useState<SettlementDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api<SettlementDetail>('GET', `/admin/settlements/${encodeURIComponent(s.id)}`).then((res) =>
      res.ok ? setDetail(res.data) : setError(res.error.message),
    );
  }, [s.id]);

  return (
    <Modal title={formatMoney(s.net, s.currency)} subtitle={s.id} onClose={onClose} wide footer={<Button onClick={onClose}>Done</Button>}>
      <ModalBody>
        <Breakdown s={s} />
        {editable && payable(s) && (
          <>
            <h3 className="legend">Pay to</h3>
            <BankDetails settlement={s} />
          </>
        )}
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

const MANUAL = 'manual';

/**
 * Finance picks how to pay (owner decision 2026-12-13): through one of the payout providers set
 * up for this mode and currency (the default is preselected), or by a transfer outside Payvo that
 * is then marked paid here.
 */
function PayModal({
  settlement: s,
  providers,
  onClose,
  onDone,
}: {
  settlement: SettlementView;
  providers: PayoutProviderList;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const run = useApiAction();
  const options = providersFor(providers, s.mode, s.currency);
  const preselected = defaultProviderId(providers, s.mode, s.currency);
  const [method, setMethod] = useState<string>(options.some((p) => p.id === preselected) ? preselected! : (options[0]?.id ?? MANUAL));
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(todayIso());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const provider = options.find((p) => p.id === method);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    const path = `/admin/settlements/${encodeURIComponent(s.id)}`;
    const res = provider
      ? await run<SettlementView>('POST', `${path}/send`, { providerId: provider.id })
      : await run<SettlementView>('POST', `${path}/mark-paid`, { reference, paidOn } satisfies MarkSettlementPaid);
    setBusy(false);
    if (!res.ok) {
      if (res.error.code === 'VALIDATION_FAILED') setErrors(fieldErrors(res.error));
      else setFormError(res.error.message);
      return;
    }
    if (!provider) return onDone(`${s.id} marked paid · merchant emailed`);
    if (res.data.status === 'failed') return onDone(`${provider.name} refused ${s.id}: ${res.data.failureReason ?? 'see the settlement'}`);
    onDone(res.data.status === 'paid' ? `${s.id} paid via ${provider.name} · merchant emailed` : `${s.id} sent via ${provider.name}`);
  }

  return (
    <Modal title={`Pay ${s.id}`} subtitle={`${s.merchant.legalName} · ${formatMoney(s.net, s.currency)}`} onClose={onClose} dismissible={!busy} wide>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <ModalBody>
          <fieldset className="field fieldset">
            <legend className="legend">How</legend>
            <div className="choice-row">
              {options.map((p) => (
                <label key={p.id} className="choice">
                  <input type="radio" name="pay-method" value={p.id} checked={method === p.id} onChange={() => setMethod(p.id)} />
                  Send via {p.name}
                </label>
              ))}
              <label className="choice">
                <input type="radio" name="pay-method" value={MANUAL} checked={method === MANUAL} onChange={() => setMethod(MANUAL)} />
                Mark paid manually
              </label>
            </div>
          </fieldset>
          <BankDetails settlement={s} />
          {provider ? (
            <div className="modal-note">
              {provider.name} sends {formatMoney(s.net, s.currency)} to this account. The settlement shows as Sending until {provider.name} confirms; then the
              merchant gets an email and a settlement.paid webhook. If the bank returns it, it shows as Failed and can be paid again.
            </div>
          ) : (
            <>
              <div className="field-row">
                <TextField
                  label="Transfer reference *"
                  placeholder="Bank transfer reference"
                  maxLength={200}
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  error={errors.reference}
                />
                <TextField
                  label="Paid on *"
                  type="date"
                  min={s.createdAt.slice(0, 10)}
                  max={todayIso()}
                  value={paidOn}
                  onChange={(e) => setPaidOn(e.target.value)}
                  error={errors.paidOn}
                />
              </div>
              <div className="modal-note">
                Send {formatMoney(s.net, s.currency)} first. The merchant gets an email and a settlement.paid webhook. This can&apos;t be undone.
              </div>
            </>
          )}
          {formError && <Alert tone="err">{formError}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} disabled={!s.bank && !!provider}>
            {provider ? `Send ${formatMoney(s.net, s.currency)}` : 'Mark Paid'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function MarkFailedModal({ settlement: s, onClose, onDone }: { settlement: SettlementView; onClose: () => void; onDone: () => void }) {
  const run = useApiAction();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    setFormError(null);
    const res = await run('POST', `/admin/settlements/${encodeURIComponent(s.id)}/mark-failed`, { reason });
    setBusy(false);
    if (res.ok) return onDone();
    if (res.error.code === 'VALIDATION_FAILED') setError(fieldErrors(res.error).reason);
    else setFormError(res.error.message);
  }

  return (
    <Modal title={`Transfer for ${s.id} failed?`} subtitle={`${s.merchant.legalName} · ${formatMoney(s.net, s.currency)}`} onClose={onClose} dismissible={!busy}>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <ModalBody>
          <TextAreaField
            label="What happened *"
            placeholder="e.g. Bank returned the transfer: account closed"
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            error={error}
          />
          <div className="modal-note">The payout stays owed: once the merchant fixes their account, pay it again.</div>
          {formError && <Alert tone="err">{formError}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" loading={busy}>
            Mark Failed
          </Button>
        </div>
      </form>
    </Modal>
  );
}

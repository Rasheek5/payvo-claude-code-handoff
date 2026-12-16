'use client';
import { useState, type FormEvent } from 'react';
import type { MarkSettlementPaid, PaymentMode, PayoutProviderList, SettlementBankDetails, SettlementList, SettlementStatus, SettlementView } from '@payvo/schemas';
import { Alert, Button, CopyButton, Modal, ModalBody, TextAreaField, TextField, Toast, billingDate, todayIso, useToast } from '@payvo/ui';
import { api, fieldErrors } from '@payvo/ui/auth';
import { SettlementsView, payable, useApiAction } from '@payvo/ui/views';
import { defaultProviderId, providersFor } from '@/lib/money-ops-format';
import { formatMoney } from '@/lib/payments-format';

type Acting = { kind: 'pay' | 'failed'; settlement: SettlementView } | null;

/** Admin → Settlements: the shared view plus Finance's Pay / Failed actions and the bank details to pay to. */
export function AdminSettlementsView({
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
  const close = () => setActing(null);

  return (
    <>
      <SettlementsView
        audience="admin"
        list={list}
        status={status}
        mode={mode}
        rowActions={(s) =>
          editable &&
          payable(s) && (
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
          )
        }
        detailExtra={(s) =>
          editable &&
          payable(s) && (
            <>
              <h3 className="legend">Pay to</h3>
              <BankDetails settlement={s} />
            </>
          )
        }
      />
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

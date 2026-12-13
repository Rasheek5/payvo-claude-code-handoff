'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import {
  INVOICE_PAID_VIA_LABELS,
  formatMoney,
  type InvoiceFilter,
  type InvoiceView,
  type MarkInvoicePaid,
} from '@payvo/schemas';
import {
  Alert,
  Button,
  Card,
  CopyButton,
  Modal,
  ModalBody,
  SelectField,
  TextAreaField,
  TextField,
  Toast,
  useToast,
} from '@payvo/ui';
import { fieldErrors } from '@payvo/ui/auth';
import { billingDate, invoiceBadge, todayIso } from '@/lib/billing-format';
import { useApiAction } from '@/lib/use-api-action';

const FILTERS: { value: InvoiceFilter | null; label: string }[] = [
  { value: null, label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'overdue', label: '⚠ Overdue' },
  { value: 'paid', label: '✓ Paid' },
  { value: 'void', label: 'Void' },
];

const hrefFor = (status: InvoiceFilter | null, merchantId: string | null) => {
  const q = new URLSearchParams({ tab: 'invoices' });
  if (status) q.set('status', status);
  if (merchantId) q.set('merchant', merchantId);
  return `/subscriptions?${q}`;
};

type Acting = { kind: 'paid' | 'void'; invoice: InvoiceView } | null;

/**
 * Payvo's invoices to merchants. Online payments settle themselves; bank transfers are marked
 * paid here. Voiding cancels an invoice that should not be paid (e.g. billed on the wrong plan).
 */
export function InvoicesView({
  invoices,
  status,
  merchantId,
  editable,
}: {
  invoices: InvoiceView[];
  status: InvoiceFilter | null;
  merchantId: string | null;
  editable: boolean;
}) {
  const [acting, setActing] = useState<Acting>(null);
  const [toast, showToast] = useToast();
  const merchantName = merchantId ? invoices[0]?.merchant.legalName : null;

  return (
    <>
      <div className="filters" role="group" aria-label="Filter invoices">
        {FILTERS.map((f) => (
          <Link
            key={f.label}
            href={hrefFor(f.value, merchantId)}
            className={`fbtn${f.value === status ? ' active' : ''}`}
            aria-current={f.value === status ? 'true' : undefined}
          >
            {f.label}
          </Link>
        ))}
        {merchantId && (
          <Link href={hrefFor(status, null)} className="fbtn active">
            {merchantName ?? 'One merchant'} ✕
          </Link>
        )}
      </div>
      <Card title="Invoices">
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Merchant</th>
                <th>Description</th>
                <th>Amount</th>
                <th>Issued</th>
                <th>Due / Paid</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {invoices.map((i) => {
                const badge = invoiceBadge(i);
                return (
                  <tr key={i.id}>
                    <td className="inv-num">{i.number}</td>
                    <td className="td-bold">{i.merchant.legalName}</td>
                    <td className="td-sub">{i.description}</td>
                    <td className="td-bold mono nowrap">{formatMoney(i.amount, i.currency)}</td>
                    <td className="td-sub nowrap">{billingDate(i.issuedAt)}</td>
                    <td className="td-sub">
                      {i.paidAt
                        ? `${billingDate(i.paidAt)}${i.paidVia ? ` · ${INVOICE_PAID_VIA_LABELS[i.paidVia]}` : ''}`
                        : billingDate(i.dueAt)}
                    </td>
                    <td>
                      <span
                        className={`badge ${badge.tone}`}
                        title={i.voidReason ?? i.paidReference ?? undefined}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td className="td-actions">
                      <CopyButton value={i.url} label="Copy link" />
                      {editable && i.status === 'open' && (
                        <>
                          <Button
                            size="sm"
                            variant="success-soft"
                            onClick={() => setActing({ kind: 'paid', invoice: i })}
                          >
                            Mark paid
                          </Button>
                          <Button
                            size="sm"
                            variant="danger-soft"
                            onClick={() => setActing({ kind: 'void', invoice: i })}
                          >
                            Void
                          </Button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
              {invoices.length === 0 && (
                <tr>
                  <td colSpan={8} className="tbl-empty">
                    No invoices here.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      {acting?.kind === 'paid' && (
        <MarkPaidModal
          invoice={acting.invoice}
          onClose={() => setActing(null)}
          onDone={() => {
            setActing(null);
            showToast(`${acting.invoice.number} marked paid · receipt emailed`);
          }}
        />
      )}
      {acting?.kind === 'void' && (
        <VoidModal
          invoice={acting.invoice}
          onClose={() => setActing(null)}
          onDone={() => {
            setActing(null);
            showToast(`${acting.invoice.number} voided`);
          }}
        />
      )}
      <Toast message={toast} />
    </>
  );
}

function MarkPaidModal({
  invoice,
  onClose,
  onDone,
}: {
  invoice: InvoiceView;
  onClose: () => void;
  onDone: () => void;
}) {
  const run = useApiAction();
  const [via, setVia] = useState<MarkInvoicePaid['via']>('bank_transfer');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(todayIso());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    const body: MarkInvoicePaid = { via, reference, paidOn };
    const res = await run('POST', `/admin/invoices/${invoice.id}/mark-paid`, body);
    setBusy(false);
    if (res.ok) return onDone();
    if (res.error.code === 'VALIDATION_FAILED') setErrors(fieldErrors(res.error));
    else setFormError(res.error.message);
  }

  return (
    <Modal
      title={`Mark ${invoice.number} paid`}
      subtitle={`${invoice.merchant.legalName} · ${formatMoney(invoice.amount, invoice.currency)}`}
      onClose={onClose}
      dismissible={!busy}
    >
      <form onSubmit={(e) => void submit(e)} noValidate>
        <ModalBody>
          <div className="field-row">
            <SelectField
              label="Received by *"
              value={via}
              onChange={(e) => setVia(e.target.value as MarkInvoicePaid['via'])}
            >
              <option value="bank_transfer">{INVOICE_PAID_VIA_LABELS.bank_transfer}</option>
              <option value="other">{INVOICE_PAID_VIA_LABELS.other}</option>
            </SelectField>
            <TextField
              label="Paid on *"
              type="date"
              min={invoice.issuedAt.slice(0, 10)}
              max={todayIso()}
              value={paidOn}
              onChange={(e) => setPaidOn(e.target.value)}
              error={errors.paidOn}
            />
          </div>
          <TextField
            label="Reference *"
            placeholder="Bank transfer reference"
            maxLength={200}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            error={errors.reference}
          />
          <div className="modal-note">
            The merchant gets a receipt by email. Check the amount reached Payvo&apos;s account
            first: this can&apos;t be undone.
          </div>
          {formError && <Alert tone="err">{formError}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Mark Paid
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function VoidModal({
  invoice,
  onClose,
  onDone,
}: {
  invoice: InvoiceView;
  onClose: () => void;
  onDone: () => void;
}) {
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
    const res = await run('POST', `/admin/invoices/${invoice.id}/void`, { reason });
    setBusy(false);
    if (res.ok) return onDone();
    if (res.error.code === 'VALIDATION_FAILED') setError(fieldErrors(res.error).reason);
    else setFormError(res.error.message);
  }

  return (
    <Modal
      title={`Void ${invoice.number}?`}
      subtitle={`${invoice.merchant.legalName} · ${formatMoney(invoice.amount, invoice.currency)}`}
      onClose={onClose}
      dismissible={!busy}
    >
      <form onSubmit={(e) => void submit(e)} noValidate>
        <ModalBody>
          <TextAreaField
            label="Reason *"
            placeholder="e.g. Billed on the wrong plan"
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            error={error}
          />
          <div className="modal-note">
            The invoice can no longer be paid and its pay link shows it as cancelled. The merchant
            is not emailed.
          </div>
          {formError && <Alert tone="err">{formError}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" loading={busy}>
            Void Invoice
          </Button>
        </div>
      </form>
    </Modal>
  );
}

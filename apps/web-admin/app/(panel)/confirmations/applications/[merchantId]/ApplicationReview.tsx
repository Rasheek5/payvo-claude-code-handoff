'use client';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import {
  COUNTRY_NAMES,
  CUSTOM_PLAN_CHOICE,
  KYC_DOCUMENTS,
  PAYMENT_METHOD_INFO,
  WEBSITE_CHECKS,
  type ApplicationDetail,
  type Country,
} from '@payvo/schemas';
import {
  Button,
  Card,
  ConfirmDialog,
  Modal,
  ModalBody,
  TextAreaField,
  Toast,
  formatDateTime,
  initials,
  useToast,
} from '@payvo/ui';
import { MerchantStatusPill } from '@/components/MerchantStatusPill';
import { useApiAction } from '@/lib/use-api-action';

const fileUrl = (merchantId: string, fileId: string) =>
  `/api/admin/applications/${encodeURIComponent(merchantId)}/files/${encodeURIComponent(fileId)}`;
const size = (b: number) =>
  b < 1024 * 1024 ? `${(b / 1024).toFixed(1)} KB` : `${(b / (1024 * 1024)).toFixed(1)} MB`;

/** One merchant application: everything the merchant submitted, the KYC files, and the decision. */
export function ApplicationReview({ app }: { app: ApplicationDetail }) {
  const [deciding, setDeciding] = useState<'approve' | 'reject' | null>(null);
  const [toast, showToast] = useToast(4000);
  const b = app.business;
  const name = b.legalName ?? 'Unnamed business';
  const pending = app.status === 'PENDING_REVIEW';

  return (
    <>
      <header className="md-head">
        <Link href="/confirmations" className="btn btn-default btn-sm">
          ← Back
        </Link>
        <div className="m-ava m-ava-lg" aria-hidden>
          {initials(name)}
        </div>
        <div>
          <h1 className="md-name">{name}</h1>
          <div className="md-email">
            {app.owner ? `${app.owner.name ?? '—'} · ${app.owner.email}` : 'No owner'}
          </div>
        </div>
        <div className="md-badges">
          <MerchantStatusPill status={app.status} />
          <span className="mpill">{app.reference}</span>
          <Link className="mpill mpill-gray" href={`/merchants/${app.merchantId}`}>
            {app.merchantId}
          </Link>
        </div>
      </header>

      <div className="app-grid">
        <div>
          <Card title="Business details">
            <dl className="kv card-body">
              <Row label="Legal name">{b.legalName}</Row>
              <Row label="Trading name">{b.tradingName}</Row>
              <Row label="Registration no." mono>
                {b.registrationNumber}
              </Row>
              <Row label="Entity type">{b.entityType}</Row>
              <Row label="Incorporated">{b.incorporatedOn}</Row>
              <Row label="Industry">{b.industry}</Row>
              <Row label="Description">{b.description}</Row>
              <Row label="Address">
                {[
                  b.street,
                  b.city,
                  b.state,
                  b.postalCode,
                  b.country && COUNTRY_NAMES[b.country as Country],
                ]
                  .filter(Boolean)
                  .join(', ')}
              </Row>
              <Row label="Email">{b.businessEmail}</Row>
              <Row label="Phone">{b.phone && `${b.phonePrefix ?? ''} ${b.phone}`}</Row>
              <Row label="Website">
                {b.website && (
                  <a href={b.website} target="_blank" rel="noreferrer noopener" className="mono">
                    {b.website}
                  </a>
                )}
              </Row>
              <Row label="Support email">{b.supportEmail}</Row>
            </dl>
          </Card>

          <Card title={`Directors / UBOs (${app.directors.length})`}>
            <div className="card-body">
              {app.directors.map((d) => (
                <div key={d.id}>
                  <div className="app-sub">
                    {d.firstName} {d.lastName} {d.primary && '· Primary'}
                  </div>
                  <dl className="kv">
                    <Row label="Role">{d.role}</Row>
                    <Row label="Date of birth">{d.dob}</Row>
                    <Row label="Nationality">{d.nationality}</Row>
                    <Row label="ID">
                      {d.idType} · <span className="mono">{d.idNumber}</span>
                    </Row>
                    <Row label="Ownership">
                      {d.ownership !== undefined ? `${d.ownership}%` : undefined}
                    </Row>
                    <Row label="Email">{d.email}</Row>
                    <Row label="Address">{d.address}</Row>
                  </dl>
                </div>
              ))}
              {app.directors.length === 0 && <p className="td-sub">Not completed.</p>}
            </div>
          </Card>

          <Card title="KYC documents">
            <div className="card-body flush">
              <ul className="app-list">
                {KYC_DOCUMENTS.map((doc) => {
                  const files = app.files.filter((f) => f.documentType === doc.type);
                  return (
                    <li key={doc.type}>
                      <span
                        className={`app-dot ${files.length ? 'pass' : doc.required ? 'fail' : ''}`}
                      />
                      <div className="grow">
                        <div className="name">
                          {doc.name} {!doc.required && <span className="td-sub">(optional)</span>}
                        </div>
                        {files.length === 0 && (
                          <div className="sub">{doc.required ? 'Missing' : 'Not uploaded'}</div>
                        )}
                        {files.map((f) => (
                          <div key={f.id}>
                            <a
                              className="file"
                              href={fileUrl(app.merchantId, f.id)}
                              download={f.fileName}
                            >
                              ↓ {f.fileName}
                            </a>{' '}
                            <span className="sub">
                              {size(f.size)} · {formatDateTime(f.createdAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </Card>

          <Card title={`Settlement accounts (${app.bankAccounts.length})`}>
            <div className="card-body">
              {app.bankAccounts.map((a) => (
                <div key={a.id}>
                  <div className="app-sub">
                    {a.bankName} · {a.currency} {a.primary && '· Primary'}
                  </div>
                  <dl className="kv">
                    <Row label="Holder">{a.holderName}</Row>
                    <Row label="Account no." mono>
                      {a.accountNumber}
                    </Row>
                    <Row label="SWIFT / BIC" mono>
                      {a.swift}
                    </Row>
                    <Row label="Branch code" mono>
                      {a.branchCode}
                    </Row>
                    <Row label="IBAN" mono>
                      {a.iban}
                    </Row>
                    <Row label="Label">{a.label}</Row>
                  </dl>
                </div>
              ))}
              {app.bankAccounts.length === 0 && <p className="td-sub">Not completed.</p>}
            </div>
          </Card>

          <Card title="Payment configuration">
            <dl className="kv card-body">
              <Row label="Methods">
                {app.paymentConfig.methods?.map((m) => PAYMENT_METHOD_INFO[m].label).join(', ')}
              </Row>
              <Row label="Monthly volume">{app.paymentConfig.monthlyVolume}</Row>
              <Row label="Average transaction">{app.paymentConfig.averageTransaction}</Row>
              <Row label="Peak currency">{app.paymentConfig.peakCurrency}</Row>
              <Row label="Customers from">{app.paymentConfig.acceptCountries}</Row>
              <Row label="Refund window">{app.paymentConfig.refundWindow}</Row>
              <Row label="Chargeback rate">{app.paymentConfig.chargebackRate}</Row>
              <Row label="Notes">{app.paymentConfig.notes}</Row>
            </dl>
          </Card>
        </div>

        <div className="app-side">
          <Card title="Decision">
            <div className="card-body app-decide">
              {pending ? (
                <>
                  <Button variant="success-soft" onClick={() => setDeciding('approve')}>
                    ✓ Approve application
                  </Button>
                  <Button variant="danger-soft" onClick={() => setDeciding('reject')}>
                    ✕ Request changes
                  </Button>
                </>
              ) : (
                <p className="td-sub">
                  {app.status === 'APPROVED'
                    ? 'Approved.'
                    : app.status === 'REJECTED'
                      ? 'Waiting for the merchant to resubmit.'
                      : 'Not submitted yet.'}
                </p>
              )}
              {app.history.map((h) => (
                <div className="app-history" key={h.decidedAt}>
                  <strong>
                    {h.decision === 'APPROVED' ? '✓ Approved' : '✕ Changes requested'}
                  </strong>{' '}
                  by {h.reviewer} · {formatDateTime(h.decidedAt)}
                  {h.reason && <div className="reason">{h.reason}</div>}
                </div>
              ))}
              {app.submittedAt && (
                <div className="app-history">Submitted {formatDateTime(app.submittedAt)}</div>
              )}
            </div>
          </Card>

          <Card title="Plan">
            <dl className="kv card-body">
              <Row label="Plan">
                {app.plan.planId === CUSTOM_PLAN_CHOICE
                  ? 'Custom (quote requested)'
                  : (app.planName ?? undefined)}
              </Row>
              <Row label="Billing">
                {app.plan.cycle === 'annual' ? 'Annual' : app.plan.cycle ? 'Monthly' : undefined}
              </Row>
              {app.plan.custom && (
                <>
                  <Row label="Volume">{app.plan.custom.monthlyVolume}</Row>
                  <Row label="Avg size">{app.plan.custom.averageTransaction}</Row>
                  <Row label="Countries">{app.plan.custom.countries}</Row>
                  <Row label="Accounts">{app.plan.custom.accounts}</Row>
                  <Row label="Special">{app.plan.custom.specialMethods?.join(', ')}</Row>
                  <Row label="Notes">{app.plan.custom.notes}</Row>
                </>
              )}
            </dl>
          </Card>

          <Card title="Website checks">
            <div className="card-body flush">
              {app.website ? (
                <ul className="app-list">
                  {WEBSITE_CHECKS.map((c) => {
                    const r = app.website!.results.find((x) => x.id === c.id);
                    return (
                      <li key={c.id}>
                        <span className={`app-dot ${r?.status ?? ''}`} />
                        <div className="grow">
                          <div className="name">{c.label}</div>
                          <div className="sub" title={r?.url ?? undefined}>
                            {r?.status === 'manual'
                              ? 'Check by hand on the website'
                              : (r?.detail ?? '—')}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="td-sub card-body">Not run.</p>
              )}
            </div>
          </Card>
        </div>
      </div>

      {deciding === 'approve' && (
        <ApproveDialog
          app={app}
          name={name}
          onClose={() => setDeciding(null)}
          onDone={() => showToast(`${name} approved`)}
        />
      )}
      {deciding === 'reject' && (
        <RejectModal
          app={app}
          name={name}
          onClose={() => setDeciding(null)}
          onDone={() => showToast('Changes requested; the merchant has been emailed')}
        />
      )}
      <Toast message={toast} />
    </>
  );
}

function Row({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  const empty =
    children === undefined || children === null || children === '' || children === false;
  return (
    <>
      <dt>{label}</dt>
      <dd className={mono && !empty ? 'mono' : undefined}>{empty ? '—' : children}</dd>
    </>
  );
}

function ApproveDialog({
  app,
  name,
  onClose,
  onDone,
}: {
  app: ApplicationDetail;
  name: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const run = useApiAction();
  return (
    <ConfirmDialog
      title="Approve application?"
      confirmLabel="Approve"
      tone="primary"
      onClose={onClose}
      onConfirm={async () => {
        const res = await run('POST', `/admin/applications/${app.merchantId}/decision`, {
          decision: 'APPROVED',
        });
        if (!res.ok) return res.error.message;
        onDone();
      }}
    >
      <strong>{name}</strong> ({app.reference}) will be approved and its owner emailed. Their
      subscription starts now and live API keys can be issued.
    </ConfirmDialog>
  );
}

function RejectModal({
  app,
  name,
  onClose,
  onDone,
}: {
  app: ApplicationDetail;
  name: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const run = useApiAction();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    setError(null);
    const res = await run('POST', `/admin/applications/${app.merchantId}/decision`, {
      decision: 'REJECTED',
      reason,
    });
    setBusy(false);
    if (!res.ok) return setError(res.error.issues?.[0]?.message ?? res.error.message);
    onDone();
    onClose();
  }

  return (
    <Modal
      title="Request changes"
      subtitle={`${name} · ${app.reference}`}
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={busy}
            onClick={() => void send()}
            disabled={reason.trim().length < 10}
          >
            Send to merchant
          </Button>
        </>
      }
    >
      <ModalBody>
        <TextAreaField
          label="What the merchant needs to fix"
          rows={5}
          maxLength={2000}
          autoFocus
          value={reason}
          error={error ?? undefined}
          hint="Sent to the merchant by email and shown in their onboarding. Be specific."
          placeholder="e.g. The proof of address is older than 3 months. Upload a utility bill from the last 3 months."
          onChange={(e) => setReason(e.target.value)}
        />
      </ModalBody>
    </Modal>
  );
}

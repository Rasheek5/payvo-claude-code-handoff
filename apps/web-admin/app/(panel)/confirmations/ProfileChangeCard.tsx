'use client';
import { useState } from 'react';
import { PROFILE_SECTION_LABELS, type AdminProfileChange } from '@payvo/schemas';
import { Alert, Button, Modal, TextAreaField, formatDate, formatRelative } from '@payvo/ui';
import { fieldErrors } from '@payvo/ui/auth';
import { AccountsTable, BusinessFacts, DirectorsTable, PROFILE_CHANGE_STATUS, useApiAction } from '@payvo/ui/views';

/** One merchant's Business Profile change request in admin → Confirmations → Profile changes. */
export function ProfileChangeCard({ change: c, editable }: { change: AdminProfileChange; editable: boolean }) {
  const [open, setOpen] = useState(false);
  const status = PROFILE_CHANGE_STATUS[c.status];
  return (
    <div className="conf-card">
      <div className="conf-amt">
        {PROFILE_SECTION_LABELS[c.section]}
        <div className="conf-amt-sub">{formatRelative(c.submittedAt)}</div>
      </div>
      <div className="conf-meta">
        <div className="conf-merch">
          {c.merchantName}
          {c.status !== 'pending' && <span className={`badge ${status.badge}`}>{status.label}</span>}
        </div>
        <div className="conf-detail">
          Sent by {c.submittedBy} · {formatDate(c.submittedAt)}
          {c.reviewedBy && ` · ${status.label} by ${c.reviewedBy}`}
          {c.note && ` · “${c.note}”`}
        </div>
      </div>
      <div className="conf-actions">
        <Button variant="default" className="btn-sm" onClick={() => setOpen(true)}>
          🔍 Review
        </Button>
      </div>
      {open && <ReviewModal change={c} editable={editable && c.status === 'pending'} onClose={() => setOpen(false)} />}
    </div>
  );
}

function ReviewModal({ change: c, editable, onClose }: { change: AdminProfileChange; editable: boolean; onClose: () => void }) {
  const run = useApiAction();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: 'approve' | 'reject') {
    setBusy(decision);
    const res = await run('POST', `/admin/profile-changes/${c.id}/decision`, { decision, note: note.trim() || undefined });
    setBusy(null);
    if (res.ok) return onClose();
    setError(fieldErrors(res.error).note ?? res.error.message);
  }

  return (
    <Modal
      wide
      title={`${c.merchantName}: ${PROFILE_SECTION_LABELS[c.section].toLowerCase()}`}
      subtitle={`Sent by ${c.submittedBy} on ${formatDate(c.submittedAt)}. Approving applies it at once${c.section === 'bank' ? ', and the next payout goes to the new primary account' : ''}.`}
      onClose={onClose}
      dismissible={!busy}
      footer={
        editable ? (
          <>
            <Button variant="danger-soft" loading={busy === 'reject'} disabled={!!busy} onClick={() => decide('reject')}>
              Turn down
            </Button>
            <Button loading={busy === 'approve'} disabled={!!busy} onClick={() => decide('approve')}>
              Approve change
            </Button>
          </>
        ) : (
          <Button variant="default" onClick={onClose}>
            Close
          </Button>
        )
      }
    >
      <div className="modal-body">
        {error && <Alert tone="err">{error}</Alert>}
        <Compare change={c} />
        {editable && (
          <TextAreaField
            label="Note to the merchant"
            hint="Required when turning it down: tell them what to fix."
            maxLength={1000}
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        )}
      </div>
    </Modal>
  );
}

/** Current details next to the proposed ones; changed business fields are highlighted. */
function Compare({ change: c }: { change: AdminProfileChange }) {
  const side = (label: string, body: React.ReactNode) => (
    <div>
      <h3 className="legend">{label}</h3>
      {body}
    </div>
  );
  switch (c.section) {
    case 'business':
      return (
        <div className="g2">
          {side('Now', <BusinessFacts business={c.before} />)}
          {side('Proposed', <BusinessFacts business={c.after} compare={c.before} />)}
        </div>
      );
    case 'directors':
      return (
        <>
          {side('Now', <DirectorsTable directors={c.before} />)}
          {side('Proposed', <DirectorsTable directors={c.after} />)}
        </>
      );
    case 'bank':
      return (
        <>
          {side('Now', <AccountsTable accounts={c.before} />)}
          {side('Proposed', <AccountsTable accounts={c.after} />)}
        </>
      );
  }
}

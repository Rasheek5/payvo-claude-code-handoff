'use client';
import { useState } from 'react';
import { PROFILE_SECTION_LABELS, type ProfileChangeView } from '@payvo/schemas';
import { Button, Card, ConfirmDialog, Toast, formatDate, useToast } from '@payvo/ui';
import { PROFILE_CHANGE_STATUS, useApiAction } from '@payvo/ui/views';

/** The merchant's recent change requests, with Payvo's answer; pending ones can be withdrawn. */
export function ChangesCard({ changes, editable }: { changes: ProfileChangeView[]; editable: boolean }) {
  const run = useApiAction();
  const [withdrawing, setWithdrawing] = useState<ProfileChangeView | null>(null);
  const [toast, showToast] = useToast();

  return (
    <Card title="Change requests" subtitle="Payvo reviews changes to verified details, usually within one business day.">
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Section</th>
              <th>Status</th>
              <th>Sent</th>
              <th>Payvo&apos;s answer</th>
              {editable && <th aria-label="Actions" />}
            </tr>
          </thead>
          <tbody>
            {changes.map((c) => (
              <tr key={c.id}>
                <td>
                  <div className="td-bold">{PROFILE_SECTION_LABELS[c.section]}</div>
                  <div className="td-sub">by {c.submittedBy}</div>
                </td>
                <td>
                  <span className={`badge ${PROFILE_CHANGE_STATUS[c.status].badge}`}>{PROFILE_CHANGE_STATUS[c.status].label}</span>
                </td>
                <td className="td-sub">{formatDate(c.submittedAt)}</td>
                <td>
                  {c.reviewedAt ? <div className="td-sub">{formatDate(c.reviewedAt)}</div> : '—'}
                  {c.note && <div>{c.note}</div>}
                </td>
                {editable && (
                  <td className="td-actions">
                    {c.status === 'pending' && (
                      <Button variant="ghost" className="btn-sm" onClick={() => setWithdrawing(c)}>
                        Withdraw
                      </Button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {withdrawing && (
        <ConfirmDialog
          title={`Withdraw the ${PROFILE_SECTION_LABELS[withdrawing.section].toLowerCase()} change?`}
          confirmLabel="Withdraw"
          onClose={() => setWithdrawing(null)}
          onConfirm={async () => {
            const res = await run('DELETE', `/merchant/profile/changes/${withdrawing.id}`);
            if (!res.ok) return res.error.message;
            showToast('Change withdrawn');
          }}
        >
          Payvo stops reviewing it and nothing changes. You can send a new one.
        </ConfirmDialog>
      )}
      <Toast message={toast} />
    </Card>
  );
}

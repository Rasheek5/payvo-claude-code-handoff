'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { MerchantStatus, MerchantSummary } from '@payvo/schemas';
import {
  Button,
  Card,
  FilterPills,
  PageHeader,
  Toast,
  formatDate,
  initials,
  useToast,
} from '@payvo/ui';
import { MerchantStatusPill } from '@/components/MerchantStatusPill';
import { VolumeCell } from '@/components/VolumeCell';
import { planPillClass } from '@/lib/billing-format';
import { MERCHANT_STATUS, countryTag } from '@/lib/payments-format';
import { InviteMerchantModal } from './InviteMerchantModal';

/** Prototype filter groups: "Invited" covers invited and email-opened merchants. */
const GROUPS: { value: MerchantStatus; label: string; statuses: MerchantStatus[]; tone: string }[] =
  [
    { value: 'APPROVED', label: '✓ Approved', statuses: ['APPROVED'], tone: 'green' },
    {
      value: 'PENDING_REVIEW',
      label: '⏳ Pending Review',
      statuses: ['PENDING_REVIEW'],
      tone: 'violet',
    },
    { value: 'IN_PROGRESS', label: '↻ In Progress', statuses: ['IN_PROGRESS'], tone: 'amber' },
    { value: 'INVITED', label: '📧 Invited', statuses: ['INVITED', 'EMAIL_OPENED'], tone: '' },
    { value: 'REJECTED', label: '✕ Rejected', statuses: ['REJECTED'], tone: 'red' },
  ];

/** Merchants list (payvo-admin-v3 #merch-list-view). Volume and accounts columns arrive with reporting (Phase 8). */
export function MerchantsView({
  merchants,
  editable,
}: {
  merchants: MerchantSummary[];
  editable: boolean;
}) {
  const [group, setGroup] = useState<MerchantStatus | null>(null);
  const [inviting, setInviting] = useState(false);
  const [toast, showToast] = useToast();
  const count = (statuses: MerchantStatus[]) =>
    merchants.filter((m) => statuses.includes(m.status)).length;
  const visible = useMemo(() => {
    const statuses = GROUPS.find((g) => g.value === group)?.statuses;
    return statuses ? merchants.filter((m) => statuses.includes(m.status)) : merchants;
  }, [merchants, group]);

  return (
    <>
      <PageHeader
        title="Merchants"
        subtitle="Manage all registered merchants and onboarding pipeline."
        actions={editable && <Button onClick={() => setInviting(true)}>+ Invite Merchant</Button>}
      />
      <div className="g6">
        <div className="sc">
          <div className="sc-label">Total</div>
          <div className="sc-val">{merchants.length}</div>
        </div>
        {GROUPS.map((g) => (
          <div className="sc" key={g.value}>
            <div className="sc-label">{MERCHANT_STATUS[g.value].label}</div>
            <div className={`sc-val ${g.tone}`}>{count(g.statuses)}</div>
          </div>
        ))}
      </div>
      <div className="filters">
        <FilterPills
          label="Filter by onboarding status"
          options={[
            { value: null, label: `All (${merchants.length})` },
            ...GROUPS.map((g) => ({ value: g.value, label: `${g.label} (${count(g.statuses)})` })),
          ]}
          value={group}
          onChange={setGroup}
        />
      </div>
      <Card title="All Merchants">
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Merchant</th>
                <th>Country</th>
                <th>Plan</th>
                <th>Onboarding Status</th>
                <th>Volume</th>
                <th>Accounts</th>
                <th>Invited</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {visible.map((m) => (
                <tr key={m.id}>
                  <td>
                    <div className="m-cell">
                      <div className="m-ava" aria-hidden>
                        {initials(m.legalName)}
                      </div>
                      <div>
                        <div className="m-nm">{m.legalName}</div>
                        <div className="m-em">{m.ownerEmail ?? '—'}</div>
                      </div>
                    </div>
                  </td>
                  <td>{countryTag(m.country)}</td>
                  <td>
                    {m.plan ? <span className={planPillClass(m.plan)}>{m.plan.name}</span> : '—'}
                  </td>
                  <td>
                    <MerchantStatusPill status={m.status} />
                  </td>
                  <td>
                    <VolumeCell volume={m.volume} />
                  </td>
                  <td className="td-accounts">
                    {m.accountCount} {m.accountCount === 1 ? 'account' : 'accounts'}
                  </td>
                  <td className="td-sub">{formatDate(m.createdAt)}</td>
                  <td className="td-actions">
                    <Link
                      className="btn btn-default btn-sm"
                      href={`/merchants/${m.id}`}
                      aria-label={`View ${m.legalName}`}
                    >
                      View →
                    </Link>
                  </td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={8} className="tbl-empty">
                    {merchants.length === 0
                      ? 'No merchants yet. Invite one to start onboarding.'
                      : 'No merchants with this status.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      {inviting && (
        <InviteMerchantModal
          onClose={() => setInviting(false)}
          onInvited={(email) => {
            setInviting(false);
            showToast(`Invite sent to ${email}`);
          }}
        />
      )}
      <Toast message={toast} />
    </>
  );
}

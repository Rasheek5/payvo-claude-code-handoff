'use client';
import Link from 'next/link';
import { useState } from 'react';
import type { VendorDetail, VendorStatus } from '@payvo/schemas';
import { Button, PageHeader, Toast, useToast } from '@payvo/ui';
import { VENDOR_STATUS, countriesLabel, vendorFlag } from '@/lib/vendor-format';
import { useApiAction } from '@/lib/use-api-action';
import { VendorFormModal } from '../VendorFormModal';
import { CoverageTab } from './tabs/CoverageTab';
import { CredentialsTab } from './tabs/CredentialsTab';
import { FeesTab } from './tabs/FeesTab';
import { HealthTab } from './tabs/HealthTab';
import { MerchantsTab } from './tabs/MerchantsTab';
import { OverviewTab } from './tabs/OverviewTab';
import { VENDOR_TABS, type VendorTab } from './tabs';

/** Next status offered in the header, per current status. */
const STATUS_ACTION: Record<
  VendorStatus,
  { to: VendorStatus; label: string; variant: 'primary' | 'default' }
> = {
  DRAFT: { to: 'ACTIVE', label: 'Activate', variant: 'primary' },
  PAUSED: { to: 'ACTIVE', label: 'Resume', variant: 'primary' },
  ACTIVE: { to: 'PAUSED', label: 'Pause', variant: 'default' },
};

export function VendorDetailView({
  vendor,
  tab,
  editable,
}: {
  vendor: VendorDetail;
  tab: VendorTab;
  editable: boolean;
}) {
  const run = useApiAction();
  const [toast, showToast] = useToast(4000);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const status = VENDOR_STATUS[vendor.status];
  const action = STATUS_ACTION[vendor.status];

  async function changeStatus() {
    setBusy(true);
    const res = await run('PATCH', `/admin/vendors/${vendor.id}`, { status: action.to });
    setBusy(false);
    showToast(
      res.ok
        ? `${vendor.name} is now ${VENDOR_STATUS[action.to].label.toLowerCase()}`
        : res.error.message,
    );
  }

  const counts: Partial<Record<VendorTab, number>> = {
    credentials: vendor.credentials.filter((c) => c.status === 'active').length,
    fees: vendor.fees.length,
  };

  return (
    <>
      <Link href="/vendors" className="back-link">
        ← All vendors
      </Link>
      <PageHeader
        title={`${vendorFlag(vendor.countries)} ${vendor.name}`}
        subtitle={
          <>
            <span className={`badge ${status.badge}`}>{status.label}</span> &nbsp;
            {countriesLabel(vendor.countries)} · <span className="mono">{vendor.slug}</span>
          </>
        }
        actions={
          editable && (
            <>
              <Button variant="default" onClick={() => setEditing(true)}>
                Edit
              </Button>
              <Button variant={action.variant} loading={busy} onClick={() => void changeStatus()}>
                {action.label}
              </Button>
            </>
          )
        }
      />
      <nav className="tabs" aria-label="Vendor sections">
        {VENDOR_TABS.map((t) => (
          <Link
            key={t.id}
            href={`/vendors/${vendor.id}?tab=${t.id}`}
            className={`tab${t.id === tab ? ' active' : ''}`}
            aria-current={t.id === tab ? 'page' : undefined}
            replace
            scroll={false}
          >
            {t.label}
            {counts[t.id] !== undefined && <span className="tab-count">{counts[t.id]}</span>}
          </Link>
        ))}
      </nav>

      {tab === 'overview' && <OverviewTab vendor={vendor} />}
      {tab === 'credentials' && (
        <CredentialsTab vendor={vendor} editable={editable} notify={showToast} />
      )}
      {tab === 'fees' && (
        <FeesTab
          key={vendor.fees.map((f) => f.method + f.percent + f.fixed).join()}
          vendor={vendor}
          editable={editable}
          notify={showToast}
        />
      )}
      {tab === 'coverage' && <CoverageTab vendor={vendor} />}
      {tab === 'health' && <HealthTab vendor={vendor} />}
      {tab === 'merchants' && <MerchantsTab vendor={vendor} />}

      {editing && (
        <VendorFormModal
          mode="edit"
          vendor={vendor}
          onClose={() => setEditing(false)}
          onSaved={() => showToast('Vendor updated')}
        />
      )}
      <Toast message={toast} />
    </>
  );
}

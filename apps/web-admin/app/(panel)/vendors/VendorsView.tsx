'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PAYMENT_METHOD_INFO, type VendorSummary } from '@payvo/schemas';
import { Button, EmptyState, PageHeader } from '@payvo/ui';
import {
  VENDOR_STATUS,
  countriesLabel,
  formatLatency,
  formatPercent,
  formatUptime,
  vendorFlag,
} from '@/lib/vendor-format';
import { VendorFormModal } from './VendorFormModal';

/** Vendor cards (prototype "Payment Vendors" panel) plus the dashed "Add New Vendor" card. */
export function VendorsView({
  vendors,
  editable,
}: {
  vendors: VendorSummary[];
  editable: boolean;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);

  return (
    <>
      <PageHeader
        title="Payment Vendors"
        subtitle="Manage all connected payment processor integrations."
        actions={editable && <Button onClick={() => setAdding(true)}>+ Add Vendor</Button>}
      />
      {vendors.length === 0 && !editable ? (
        <EmptyState icon="⬡" title="No vendors yet">
          A Super Admin or Operations user can add one.
        </EmptyState>
      ) : (
        <div className="vendor-grid">
          {vendors.map((v) => (
            <VendorCard key={v.id} vendor={v} />
          ))}
          {editable && (
            <button type="button" className="dashed-card" onClick={() => setAdding(true)}>
              <span className="dashed-plus" aria-hidden>
                +
              </span>
              <span className="dashed-title">Add New Vendor</span>
              <span className="dashed-sub">Stripe and Razorpay adapters available</span>
            </button>
          )}
        </div>
      )}
      {adding && (
        <VendorFormModal
          mode="create"
          onClose={() => setAdding(false)}
          onSaved={(id) => router.push(`/vendors/${id}`)}
        />
      )}
    </>
  );
}

function VendorCard({ vendor: v }: { vendor: VendorSummary }) {
  const status = VENDOR_STATUS[v.status];
  return (
    <Link
      href={`/vendors/${v.id}`}
      className={`vc${v.status === 'ACTIVE' ? ' live' : ''}`}
      aria-label={`${v.name}, ${status.label}`}
    >
      <div className="vc-top">
        <div className="vc-name-row">
          <div className="vc-logo" aria-hidden>
            {vendorFlag(v.countries)}
          </div>
          <div>
            <div className="vc-name">{v.name}</div>
            <div className="vc-country">{countriesLabel(v.countries)}</div>
          </div>
        </div>
        <span className={`sdot ${status.dot}`} title={status.label} aria-hidden />
      </div>
      <div className="vc-stats">
        <Stat label="Status" value={status.label} />
        <Stat label="Uptime (30d)" value={formatUptime(v.stats.uptime)} />
        <Stat label="Fee from" value={formatPercent(v.stats.lowestPercent)} />
        <Stat label="Avg response" value={formatLatency(v.stats.avgLatencyMs)} />
      </div>
      <div className="vc-methods">
        {v.methods.map((m) => (
          <span key={m} className="mpill" title={PAYMENT_METHOD_INFO[m].label}>
            {m}
          </span>
        ))}
      </div>
    </Link>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="vc-stat">
      <div className="vc-stat-val">{value}</div>
      <div className="vc-stat-lbl">{label}</div>
    </div>
  );
}

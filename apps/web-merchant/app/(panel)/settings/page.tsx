import type { Metadata } from 'next';
import { Card, PageHeader } from '@payvo/ui';
import { BillingSummary } from '@/components/billing/BillingSummary';
import { NoAccess } from '@/components/States';
import { canView, getBilling, requirePanelSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Settings' };

/** Settings: the merchant's Payvo plan and invoices (more sections come with later slices). */
export default async function SettingsPage() {
  const me = await requirePanelSession();
  if (!canView(me, 'settings')) return <NoAccess module="settings" />;
  const billing = await getBilling();
  return (
    <>
      <PageHeader title="Settings" subtitle="Your Payvo plan and invoices." />
      <Card title="Plan & billing">
        <div className="card-body">{billing ? <BillingSummary billing={billing} /> : <div className="td-sub">No subscription yet.</div>}</div>
      </Card>
    </>
  );
}

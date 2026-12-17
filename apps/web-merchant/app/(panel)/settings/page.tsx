import type { Metadata } from 'next';
import { Card, PageHeader } from '@payvo/ui';
import { CustomerDataCard } from '@payvo/ui/views';
import { BillingSummary } from '@/components/billing/BillingSummary';
import { NoAccess } from '@/components/States';
import { canEdit, canView, getBilling, getRetention, requirePanelSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Settings' };

/** Settings: the merchant's Payvo plan and invoices, and its customers' data requests. */
export default async function SettingsPage() {
  const me = await requirePanelSession();
  if (!canView(me, 'settings')) return <NoAccess module="settings" />;
  const [billing, retention] = await Promise.all([getBilling(), getRetention()]);
  return (
    <>
      <PageHeader title="Settings" subtitle="Your Payvo plan, invoices and customer data requests." />
      <Card title="Plan & billing">
        <div className="card-body">{billing ? <BillingSummary billing={billing} /> : <div className="td-sub">No subscription yet.</div>}</div>
      </Card>
      {retention && (
        <CustomerDataCard audience="merchant" endpoint="/merchant/privacy" retention={retention} editable={canEdit(me, 'settings')} />
      )}
    </>
  );
}

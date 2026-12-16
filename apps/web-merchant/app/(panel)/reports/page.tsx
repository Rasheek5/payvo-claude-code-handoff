import type { Metadata } from 'next';
import { PageHeader } from '@payvo/ui';
import { ReportsView } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { canView, requirePanelSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Reports' };

/** CSV exports of the merchant's own data. Each download is audited. */
export default async function ReportsPage() {
  const me = await requirePanelSession();
  if (!canView(me, 'reports')) return <NoAccess module="reports" />;
  return (
    <>
      <PageHeader title="Reports" subtitle="Download CSV exports for a period (UTC days, up to a year)." />
      <ReportsView audience="merchant" />
    </>
  );
}

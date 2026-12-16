import type { Metadata } from 'next';
import { PageHeader } from '@payvo/ui';
import { ReportsView } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { canView, requireSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Reports' };

/** CSV exports for Finance and Compliance. Each download is audited. */
export default async function ReportsPage() {
  const me = await requireSession();
  if (!canView(me, 'reports')) return <NoAccess module="reports" />;
  return (
    <>
      <PageHeader title="Reports" subtitle="Download CSV exports for a period (UTC days, up to a year)." />
      <ReportsView audience="admin" />
    </>
  );
}

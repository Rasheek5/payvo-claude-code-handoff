import type { Metadata } from 'next';
import { AUDIT_PAGE_SIZE, type AuditPage } from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { AuditLogView } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canView, requireSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Audit Log' };

export default async function AuditLogPage() {
  const me = await requireSession();
  if (!canView(me, 'audit')) return <NoAccess module="audit" />;
  const first = await serverGet<AuditPage>(`/admin/audit-log?limit=${AUDIT_PAGE_SIZE}`);

  return (
    <>
      <PageHeader
        title="Audit Log"
        subtitle="Every sign-in and change made by staff, merchants and the system. Entries can't be edited or deleted."
      />
      <AuditLogView audience="admin" initial={first} />
    </>
  );
}

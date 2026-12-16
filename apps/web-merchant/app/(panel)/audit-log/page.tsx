import type { Metadata } from 'next';
import { AUDIT_PAGE_SIZE, type AuditPage } from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { AuditLogView } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { canView, panelGet, requirePanelSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Audit Log' };

/** Every sign-in and change on the merchant's account, by its team or by Payvo. */
export default async function AuditLogPage() {
  const me = await requirePanelSession();
  if (!canView(me, 'audit')) return <NoAccess module="audit" />;
  const first = await panelGet<AuditPage>(`/merchant/audit-log?limit=${AUDIT_PAGE_SIZE}`);
  return (
    <>
      <PageHeader
        title="Audit Log"
        subtitle="Sign-ins and changes made by your team, and by Payvo on your account. Entries can't be edited or deleted."
      />
      <AuditLogView audience="merchant" initial={first} />
    </>
  );
}

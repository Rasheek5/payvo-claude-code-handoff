import type { Metadata } from 'next';
import type { RetentionPolicy } from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { CustomerDataCard } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Settings' };

/** Settings. Built so far: customer data requests. The prototype's General and Notifications sections come later. */
export default async function SettingsPage() {
  const me = await requireSession();
  if (!canView(me, 'settings')) return <NoAccess module="settings" />;
  const retention = await serverGet<RetentionPolicy>('/admin/privacy/retention');
  return (
    <>
      <PageHeader title="Settings" subtitle="Platform configuration and preferences." />
      <CustomerDataCard audience="admin" endpoint="/admin/privacy" retention={retention} editable={canEdit(me, 'settings')} />
    </>
  );
}

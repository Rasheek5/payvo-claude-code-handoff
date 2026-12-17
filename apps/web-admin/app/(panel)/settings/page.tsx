import type { Metadata } from 'next';
import type { AutoApproveSettings, PlatformSettingsView, RetentionPolicy } from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { CustomerDataCard } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';
import { SettingsView } from './SettingsView';

export const metadata: Metadata = { title: 'Settings' };

/** Settings: General and Notifications (payvo-admin-v3), and customer data requests. */
export default async function SettingsPage() {
  const me = await requireSession();
  if (!canView(me, 'settings')) return <NoAccess module="settings" />;
  const editable = canEdit(me, 'settings');
  const [settings, retention, autoApprove] = await Promise.all([
    serverGet<PlatformSettingsView>('/admin/settings'),
    serverGet<RetentionPolicy>('/admin/privacy/retention'),
    canView(me, 'confirmations') ? serverGet<AutoApproveSettings>('/admin/risk-settings/auto-approve') : null,
  ]);
  return (
    <>
      <PageHeader title="Settings" subtitle="Platform configuration and preferences." />
      <SettingsView maintenance={settings.maintenance} notifications={settings.notifications} autoApprove={autoApprove} editable={editable} />
      <CustomerDataCard audience="admin" endpoint="/admin/privacy" retention={retention} editable={editable} />
    </>
  );
}

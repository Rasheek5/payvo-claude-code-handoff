import type { Metadata } from 'next';
import type { MethodSettingView } from '@payvo/schemas';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';
import { MethodsView } from './MethodsView';

export const metadata: Metadata = { title: 'Pay Methods' };

export default async function MethodsPage() {
  const me = await requireSession();
  if (!canView(me, 'methods')) return <NoAccess module="methods" />;
  const settings = await serverGet<MethodSettingView[]>('/admin/payment-methods');
  return <MethodsView settings={settings} editable={canEdit(me, 'methods')} />;
}

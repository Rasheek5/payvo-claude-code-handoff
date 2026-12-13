import type { Metadata } from 'next';
import type { VendorSummary } from '@payvo/schemas';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';
import { VendorsView } from './VendorsView';

export const metadata: Metadata = { title: 'Vendors' };

export default async function VendorsPage() {
  const me = await requireSession();
  if (!canView(me, 'vendors')) return <NoAccess module="vendors" />;
  const vendors = await serverGet<VendorSummary[]>('/admin/vendors');
  return <VendorsView vendors={vendors} editable={canEdit(me, 'vendors')} />;
}

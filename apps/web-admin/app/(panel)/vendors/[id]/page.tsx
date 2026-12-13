import type { Metadata } from 'next';
import type { VendorDetail } from '@payvo/schemas';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';
import { parseVendorTab } from './tabs';
import { VendorDetailView } from './VendorDetailView';

export const metadata: Metadata = { title: 'Vendor' };

export default async function VendorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const me = await requireSession();
  if (!canView(me, 'vendors')) return <NoAccess module="vendors" />;
  const [{ id }, { tab }] = await Promise.all([params, searchParams]);
  const vendor = await serverGet<VendorDetail>(`/admin/vendors/${encodeURIComponent(id)}`);
  return (
    <VendorDetailView vendor={vendor} tab={parseVendorTab(tab)} editable={canEdit(me, 'vendors')} />
  );
}

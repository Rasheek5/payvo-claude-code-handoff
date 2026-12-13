import type { Metadata } from 'next';
import type { MerchantSummary } from '@payvo/schemas';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';
import { MerchantsView } from './MerchantsView';

export const metadata: Metadata = { title: 'Merchants' };

export default async function MerchantsPage() {
  const me = await requireSession();
  if (!canView(me, 'merchants')) return <NoAccess module="merchants" />;
  const merchants = await serverGet<MerchantSummary[]>('/admin/merchants');
  return <MerchantsView merchants={merchants} editable={canEdit(me, 'merchants')} />;
}

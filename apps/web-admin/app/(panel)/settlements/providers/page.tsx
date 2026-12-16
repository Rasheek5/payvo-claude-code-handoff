import type { Metadata } from 'next';
import type { PayoutProviderList } from '@payvo/schemas';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';
import { PayoutProvidersView } from './PayoutProvidersView';

export const metadata: Metadata = { title: 'Payout providers' };

/** Settlements → Payout providers (owner decision 2026-12-13): how Finance sends payouts. */
export default async function PayoutProvidersPage() {
  const me = await requireSession();
  if (!canView(me, 'settlements')) return <NoAccess module="settlements" />;
  const list = await serverGet<PayoutProviderList>('/admin/payout-providers');
  return <PayoutProvidersView list={list} editable={canEdit(me, 'settlements')} />;
}

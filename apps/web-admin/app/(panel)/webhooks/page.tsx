import type { Metadata } from 'next';
import { DELIVERY_STATUSES, type DeliveryPage, type DeliveryStatus } from '@payvo/schemas';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';
import { WebhooksView } from './WebhooksView';

export const metadata: Metadata = { title: 'Webhooks' };

type Search = { status?: string; merchantId?: string; cursor?: string };

export default async function WebhooksPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireSession();
  if (!canView(me, 'webhooks')) return <NoAccess module="webhooks" />;
  const search = await searchParams;
  const filters = {
    status: DELIVERY_STATUSES.find((s) => s === search.status) as DeliveryStatus | undefined,
    merchantId: search.merchantId || undefined,
    cursor: search.cursor || undefined,
  };
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
  const page = await serverGet<DeliveryPage>(`/admin/webhooks/deliveries?${qs}`);
  return <WebhooksView page={page} filters={filters} editable={canEdit(me, 'webhooks')} />;
}

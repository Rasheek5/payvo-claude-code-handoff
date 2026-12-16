import type { Metadata } from 'next';
import type { DeliveryPage } from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { WebhookDeliveriesView, deliveryFilters, deliveryQuery } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Webhooks' };

type Search = { status?: string; merchantId?: string; cursor?: string };

export default async function WebhooksPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireSession();
  if (!canView(me, 'webhooks')) return <NoAccess module="webhooks" />;
  const filters = deliveryFilters(await searchParams);
  const page = await serverGet<DeliveryPage>(`/admin/webhooks/deliveries?${deliveryQuery(filters)}`);
  return (
    <>
      <PageHeader
        title="Webhooks"
        subtitle="Signed payment events sent to merchant endpoints. Failed sends are retried for up to 2 days."
      />
      <WebhookDeliveriesView
        audience="admin"
        page={page}
        filters={filters}
        editable={canEdit(me, 'webhooks')}
      />
    </>
  );
}

import type { Metadata } from 'next';
import type { DeliveryPage, WebhookEndpointView } from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { WebhookDeliveriesView, WebhookEndpointsCard, deliveryFilters, deliveryQuery } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { canEdit, canView, panelGet, requirePanelSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Webhooks' };

type Search = Promise<{ status?: string; cursor?: string }>;

/** Where Payvo sends the merchant's payment events, and every delivery with its retries. */
export default async function WebhooksPage({ searchParams }: { searchParams: Search }) {
  const me = await requirePanelSession();
  if (!canView(me, 'webhooks')) return <NoAccess module="webhooks" />;
  const { status, cursor } = await searchParams;
  const filters = deliveryFilters({ status, cursor });
  const [endpoints, page] = await Promise.all([
    panelGet<WebhookEndpointView[]>('/merchant/webhooks/endpoints'),
    panelGet<DeliveryPage>(`/merchant/webhooks/deliveries?${deliveryQuery(filters)}`),
  ]);
  const editable = canEdit(me, 'webhooks');
  return (
    <>
      <PageHeader
        title="Webhooks"
        subtitle="Signed events about your payments, refunds, mandates and payouts. Failed sends are retried for up to 2 days."
      />
      <WebhookEndpointsCard endpoint="/merchant/webhooks/endpoints" endpoints={endpoints} editable={editable} />
      <WebhookDeliveriesView audience="merchant" page={page} filters={filters} editable={editable} />
    </>
  );
}

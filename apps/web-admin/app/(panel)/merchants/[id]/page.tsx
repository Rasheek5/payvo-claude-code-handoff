import type { Metadata } from 'next';
import {
  paymentModeSchema,
  paymentStatusSchema,
  type AdminPaymentPage,
  type MerchantApiKeyView,
  type MerchantDetail,
  type WebhookEndpointView,
} from '@payvo/schemas';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';
import { MerchantDetailView, type TabData } from './MerchantDetailView';
import { MERCHANT_TABS, parseMerchantTab } from './tabs';

export const metadata: Metadata = { title: 'Merchant' };

type Search = { tab?: string; mode?: string; status?: string; cursor?: string };

export default async function MerchantPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Search>;
}) {
  const me = await requireSession();
  if (!canView(me, 'merchants')) return <NoAccess module="merchants" />;
  const [{ id }, search] = await Promise.all([params, searchParams]);
  const tabs = MERCHANT_TABS.filter((t) => canView(me, t.module));
  const requested = parseMerchantTab(search.tab);
  const tab = tabs.some((t) => t.id === requested) ? requested : 'overview';
  const mid = encodeURIComponent(id);

  const merchant = await serverGet<MerchantDetail>(`/admin/merchants/${mid}`);
  let data: TabData = { tab: 'overview' };
  if (tab === 'payments') {
    const filters = {
      mode: paymentModeSchema.safeParse(search.mode).data,
      status: paymentStatusSchema.safeParse(search.status).data,
      cursor: search.cursor,
    };
    const qs = new URLSearchParams({ merchantId: id, limit: '25' });
    for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
    data = {
      tab,
      filters,
      page: await serverGet<AdminPaymentPage>(`/admin/payments?${qs}`),
      refunds: canEdit(me, 'refunds') ? 'edit' : canView(me, 'refunds') ? 'view' : 'none',
    };
  } else if (tab === 'api-keys') {
    data = {
      tab,
      keys: await serverGet<MerchantApiKeyView[]>(`/admin/merchants/${mid}/api-keys`),
      editable: canEdit(me, 'apiKeys'),
    };
  } else if (tab === 'webhooks') {
    data = {
      tab,
      endpoints: await serverGet<WebhookEndpointView[]>(
        `/admin/merchants/${mid}/webhook-endpoints`,
      ),
      editable: canEdit(me, 'webhooks'),
    };
  }

  return <MerchantDetailView merchant={merchant} tabs={tabs.map((t) => t.id)} data={data} />;
}

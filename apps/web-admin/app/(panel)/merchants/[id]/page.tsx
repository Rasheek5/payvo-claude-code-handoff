import type { Metadata } from 'next';
import {
  paymentModeSchema,
  paymentStatusSchema,
  type AdminPaymentPage,
  type MerchantAccountList,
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

type Search = { tab?: string; mode?: string; status?: string; accountId?: string; cursor?: string };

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
      accountId: search.accountId,
      cursor: search.cursor,
    };
    const qs = new URLSearchParams({ merchantId: id, limit: '25' });
    for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v);
    const [page, accounts] = await Promise.all([
      serverGet<AdminPaymentPage>(`/admin/payments?${qs}`),
      serverGet<MerchantAccountList>(`/admin/merchants/${mid}/accounts`),
    ]);
    data = {
      tab,
      filters,
      page,
      accounts: accounts.data.map((a) => ({ id: a.id, name: a.name })),
      refunds: canEdit(me, 'refunds') ? 'edit' : canView(me, 'refunds') ? 'view' : 'none',
    };
  } else if (tab === 'accounts') {
    data = {
      tab,
      list: await serverGet<MerchantAccountList>(`/admin/merchants/${mid}/accounts`),
      editable: canEdit(me, 'merchants'),
    };
  } else if (tab === 'api-keys') {
    const [keys, accounts] = await Promise.all([
      serverGet<MerchantApiKeyView[]>(`/admin/merchants/${mid}/api-keys`),
      serverGet<MerchantAccountList>(`/admin/merchants/${mid}/accounts`),
    ]);
    data = {
      tab,
      keys,
      accounts: accounts.data.map((a) => ({ id: a.id, name: a.name })),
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

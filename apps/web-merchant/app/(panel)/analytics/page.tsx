import type { Metadata } from 'next';
import type { AnalyticsView as Analytics } from '@payvo/schemas';
import { AnalyticsView, insightsQuery, parseMode } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { canView, panelGet, requirePanelSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Analytics' };

type Search = Promise<{ mode?: string; currency?: string; month?: string }>;

/** Analytics for the merchant's own payments (the admin page's shared view). */
export default async function AnalyticsPage({ searchParams }: { searchParams: Search }) {
  const me = await requirePanelSession();
  if (!canView(me, 'analytics')) return <NoAccess module="analytics" />;
  const params = await searchParams;
  const mode = parseMode(params.mode);
  const q = insightsQuery(params, mode);
  const view = await panelGet<Analytics>(`/merchant/insights/analytics?${q}`);
  return <AnalyticsView view={view} mode={mode} params={{ currency: q.get('currency') ?? undefined, month: params.month }} subtitle="Your payment volume and growth" />;
}

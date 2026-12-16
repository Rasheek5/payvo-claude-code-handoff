import type { Metadata } from 'next';
import type { AnalyticsView as Analytics } from '@payvo/schemas';
import { AnalyticsView, insightsQuery, parseMode } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canView, requireSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Analytics' };

type Search = Promise<{ mode?: string; currency?: string; month?: string }>;

/** Analytics across all merchants (shared view, payvo-admin-v3 #panel-analytics). */
export default async function AnalyticsPage({ searchParams }: { searchParams: Search }) {
  const me = await requireSession();
  if (!canView(me, 'analytics')) return <NoAccess module="analytics" />;
  const params = await searchParams;
  const mode = parseMode(params.mode);
  const q = insightsQuery(params, mode);
  const view = await serverGet<Analytics>(`/admin/insights/analytics?${q}`);
  return <AnalyticsView view={view} mode={mode} params={{ currency: q.get('currency') ?? undefined, month: params.month }} subtitle="Platform-wide volume and growth metrics" />;
}

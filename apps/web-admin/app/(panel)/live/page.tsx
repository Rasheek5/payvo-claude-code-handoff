import type { Metadata } from 'next';
import Link from 'next/link';
import {
  COUNTRY_FLAGS,
  LIVE_FILTERS,
  REVENUE_GRANULARITIES,
  countrySchema,
  type LiveFeed,
  type LiveFilter,
  type RevenueGranularity,
  type RevenueView,
} from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { ModeCurrencyBar } from '@/components/ModeCurrencyBar';
import { NoAccess } from '@/components/States';
import { parseMode } from '@/lib/insights-format';
import { serverGet } from '@/lib/server-api';
import { canView, requireSession } from '@/lib/session';
import { LiveFeedView } from './LiveFeedView';
import { RevenueCosts } from './RevenueCosts';

export const metadata: Metadata = { title: 'Live Activity' };

type Search = Promise<{ tab?: string; mode?: string; filter?: string; country?: string; currency?: string; granularity?: string }>;

/**
 * Live Activity (payvo-admin-v3 #panel-live + docs/03 item 5): the real-time feed of payments,
 * refunds and mandates, and Revenue & Costs (volume, vendor costs at cost, subscription revenue).
 */
export default async function LivePage({ searchParams }: { searchParams: Search }) {
  const me = await requireSession();
  if (!canView(me, 'live')) return <NoAccess module="live" />;
  const params = await searchParams;
  const mode = parseMode(params.mode);
  const tab = params.tab === 'revenue' ? 'revenue' : 'feed';
  const tabHref = (t: string) => {
    const q = new URLSearchParams();
    if (t !== 'feed') q.set('tab', t);
    if (mode === 'test') q.set('mode', 'test');
    return q.size ? `/live?${q}` : '/live';
  };

  return (
    <>
      <PageHeader
        title="Live Activity"
        subtitle="Real-time payment events across all merchants and countries."
        actions={<ModeCurrencyBar path="/live" params={{ tab: params.tab }} mode={mode} />}
      />
      <nav className="tabs" aria-label="Live activity">
        {(['feed', 'revenue'] as const).map((t) => (
          <Link key={t} href={tabHref(t)} className={`tab${tab === t ? ' active' : ''}`} aria-current={tab === t ? 'page' : undefined}>
            {t === 'feed' ? 'Feed' : 'Revenue & Costs'}
          </Link>
        ))}
      </nav>
      {tab === 'revenue' ? <Revenue params={params} mode={mode} /> : <Feed params={params} mode={mode} />}
    </>
  );
}

async function Feed({ params, mode }: { params: Awaited<Search>; mode: 'live' | 'test' }) {
  const filter = (LIVE_FILTERS as readonly string[]).includes(params.filter ?? '') ? (params.filter as LiveFilter) : 'all';
  const country = countrySchema.safeParse(params.country).data;
  const q = new URLSearchParams({ mode, filter });
  if (country) q.set('country', country);
  const feed = await serverGet<LiveFeed>(`/admin/insights/live?${q}`);
  return (
    <LiveFeedView
      // A new filter starts a fresh feed (and a fresh poll).
      key={q.toString()}
      initial={feed}
      mode={mode}
      filter={filter}
      country={country ?? null}
      countries={Object.keys(COUNTRY_FLAGS) as (keyof typeof COUNTRY_FLAGS)[]}
    />
  );
}

async function Revenue({ params, mode }: { params: Awaited<Search>; mode: 'live' | 'test' }) {
  const granularity = (REVENUE_GRANULARITIES as readonly string[]).includes(params.granularity ?? '')
    ? (params.granularity as RevenueGranularity)
    : 'daily';
  const q = new URLSearchParams({ mode, granularity });
  if (params.currency && /^[A-Z]{3}$/.test(params.currency)) q.set('currency', params.currency);
  const view = await serverGet<RevenueView>(`/admin/insights/revenue?${q}`);
  return <RevenueCosts view={view} params={{ tab: 'revenue', mode: mode === 'test' ? 'test' : undefined, granularity: params.granularity, currency: params.currency }} />;
}

import type { Metadata } from 'next';
import { COUNTRY_FLAGS, LIVE_FILTERS, countrySchema, type Country, type LiveFeed, type LiveFilter } from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { LiveFeedView, ModeCurrencyBar, parseMode } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { canView, panelGet, requirePanelSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Live Activity' };

type Search = Promise<{ mode?: string; filter?: string; country?: string }>;

/** Live Activity: the merchant's payments, refunds and mandates as they happen (the admin feed, scoped). */
export default async function LivePage({ searchParams }: { searchParams: Search }) {
  const me = await requirePanelSession();
  if (!canView(me, 'live')) return <NoAccess module="live" />;
  const params = await searchParams;
  const mode = parseMode(params.mode);
  const filter = (LIVE_FILTERS as readonly string[]).includes(params.filter ?? '') ? (params.filter as LiveFilter) : 'all';
  const country = countrySchema.safeParse(params.country).data;
  const q = new URLSearchParams({ mode, filter });
  if (country) q.set('country', country);
  const feed = await panelGet<LiveFeed>(`/merchant/insights/live?${q}`);

  return (
    <>
      <PageHeader title="Live Activity" subtitle="Your payment events in real time." actions={<ModeCurrencyBar path="/live" params={{}} mode={mode} />} />
      <LiveFeedView
        // A new filter starts a fresh feed (and a fresh poll).
        key={q.toString()}
        audience="merchant"
        initial={feed}
        mode={mode}
        filter={filter}
        country={country ?? null}
        countries={Object.keys(COUNTRY_FLAGS) as Country[]}
      />
    </>
  );
}

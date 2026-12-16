import type { Metadata } from 'next';
import { settlementStatusSchema, type SettlementList } from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { ModeCurrencyBar, SettlementsView, parseMode } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { canView, panelGet, requirePanelSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Settlements' };

type Search = Promise<{ status?: string; mode?: string }>;

/** The merchant's payouts: daily, T+2, per currency, net of refunds and vendor fees at cost. */
export default async function SettlementsPage({ searchParams }: { searchParams: Search }) {
  const me = await requirePanelSession();
  if (!canView(me, 'settlements')) return <NoAccess module="settlements" />;
  const params = await searchParams;
  const mode = parseMode(params.mode);
  const status = settlementStatusSchema.safeParse(params.status).data;
  const q = new URLSearchParams({ mode });
  if (status) q.set('status', status);
  const list = await panelGet<SettlementList>(`/merchant/settlements?${q}`);
  return (
    <>
      <PageHeader
        title="Settlements"
        subtitle="Daily payouts to your bank: payments two days old, less refunds and vendor fees."
        actions={<ModeCurrencyBar path="/settlements" params={{ status }} mode={mode} />}
      />
      <SettlementsView audience="merchant" list={list} status={status ?? null} mode={mode} />
    </>
  );
}

import type { Metadata } from 'next';
import { settlementStatusSchema, type SettlementList } from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { ModeCurrencyBar } from '@/components/ModeCurrencyBar';
import { NoAccess } from '@/components/States';
import { parseMode } from '@/lib/insights-format';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';
import { SettlementsView } from './SettlementsView';

export const metadata: Metadata = { title: 'Settlements' };

type Search = Promise<{ status?: string; mode?: string }>;

/**
 * Settlements (owner decision 2026-12-13): money is collected on Payvo's vendor accounts and
 * paid out daily, T+2, per merchant and currency, net of refunds and vendor fees at cost.
 * Finance sends the bank transfer and marks it paid here.
 */
export default async function SettlementsPage({ searchParams }: { searchParams: Search }) {
  const me = await requireSession();
  if (!canView(me, 'settlements')) return <NoAccess module="settlements" />;
  const params = await searchParams;
  const mode = parseMode(params.mode);
  const status = settlementStatusSchema.safeParse(params.status).data;
  const q = new URLSearchParams({ mode });
  if (status) q.set('status', status);
  const list = await serverGet<SettlementList>(`/admin/settlements?${q}`);

  return (
    <>
      <PageHeader
        title="Settlements"
        subtitle="Daily payouts to merchants: payments two days old, less refunds and vendor fees."
        actions={<ModeCurrencyBar path="/settlements" params={{ status }} mode={mode} />}
      />
      <SettlementsView list={list} status={status ?? null} mode={mode} editable={canEdit(me, 'settlements')} />
    </>
  );
}

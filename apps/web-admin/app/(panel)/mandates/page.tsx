import type { Metadata } from 'next';
import { mandateStatusSchema, type AdminMandateList } from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { ModeCurrencyBar } from '@/components/ModeCurrencyBar';
import { NoAccess } from '@/components/States';
import { parseMode } from '@/lib/insights-format';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';
import { MandatesView } from './MandatesView';

export const metadata: Metadata = { title: 'Mandates' };

type Search = Promise<{ status?: string; mode?: string }>;

/**
 * Recurring debit mandates (eGIRO in Singapore, NACH in India). Owner decision 2026-12-13: the
 * full flow runs on the test processor until real eGIRO/NACH vendors are connected.
 */
export default async function MandatesPage({ searchParams }: { searchParams: Search }) {
  const me = await requireSession();
  if (!canView(me, 'mandates')) return <NoAccess module="mandates" />;
  const params = await searchParams;
  const mode = parseMode(params.mode);
  const status = mandateStatusSchema.safeParse(params.status).data;
  const q = new URLSearchParams({ mode });
  if (status) q.set('status', status);
  const list = await serverGet<AdminMandateList>(`/admin/mandates?${q}`);

  return (
    <>
      <PageHeader
        title="Mandates"
        subtitle="Customers' authorisations for merchants to debit their bank account on a schedule."
        actions={<ModeCurrencyBar path="/mandates" params={{ status }} mode={mode} />}
      />
      <MandatesView list={list} status={status ?? null} mode={mode} editable={canEdit(me, 'mandates')} />
    </>
  );
}

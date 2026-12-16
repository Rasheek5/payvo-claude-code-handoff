import type { Metadata } from 'next';
import { mandateStatusSchema, type AdminMandateList } from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { MandatesView, ModeCurrencyBar, parseMode } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { canEdit, canView, panelGet, requirePanelSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Mandates' };

type Search = Promise<{ status?: string; mode?: string }>;

/** The merchant's recurring debit mandates (eGIRO, NACH); roles with edit access can cancel. */
export default async function MandatesPage({ searchParams }: { searchParams: Search }) {
  const me = await requirePanelSession();
  if (!canView(me, 'mandates')) return <NoAccess module="mandates" />;
  const params = await searchParams;
  const mode = parseMode(params.mode);
  const status = mandateStatusSchema.safeParse(params.status).data;
  const q = new URLSearchParams({ mode });
  if (status) q.set('status', status);
  const list = await panelGet<AdminMandateList>(`/merchant/mandates?${q}`);
  return (
    <>
      <PageHeader
        title="Mandates"
        subtitle="Your customers' authorisations to debit their bank account on a schedule."
        actions={<ModeCurrencyBar path="/mandates" params={{ status }} mode={mode} />}
      />
      <MandatesView audience="merchant" list={list} status={status ?? null} mode={mode} editable={canEdit(me, 'mandates')} />
    </>
  );
}

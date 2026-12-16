import type { Metadata } from 'next';
import { refundStatusSchema, type AdminRefundPage } from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { RefundsView, refundsQuery } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { canView, panelGet, requirePanelSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Refunds' };

type Search = Promise<{ status?: string; cursor?: string }>;

/** The merchant's refunds (made with POST /v1/refunds, or by Payvo support on request). */
export default async function RefundsPage({ searchParams }: { searchParams: Search }) {
  const me = await requirePanelSession();
  if (!canView(me, 'refunds')) return <NoAccess module="refunds" />;
  const params = await searchParams;
  const status = refundStatusSchema.safeParse(params.status).data;
  const page = await panelGet<AdminRefundPage>(`/merchant/refunds?${refundsQuery(params, status)}`);
  return (
    <>
      <PageHeader title="Refunds" subtitle="Refunds to your customers, sent to the vendor that took each payment. Create them with POST /v1/refunds." />
      <RefundsView audience="merchant" page={page} status={status} cursor={params.cursor} />
    </>
  );
}

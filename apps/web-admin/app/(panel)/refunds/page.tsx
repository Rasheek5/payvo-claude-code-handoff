import type { Metadata } from 'next';
import { refundStatusSchema, type AdminRefundPage } from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { RefundsView, refundsQuery } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canView, requireSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Refunds' };

type Search = Promise<{ status?: string; cursor?: string }>;

/**
 * Refunds across merchants (owner decision 2026-12-13: merchants refund through the API and
 * staff from a payment's detail, with no approval step). Each goes to the payment's vendor.
 */
export default async function RefundsPage({ searchParams }: { searchParams: Search }) {
  const me = await requireSession();
  if (!canView(me, 'refunds')) return <NoAccess module="refunds" />;
  const params = await searchParams;
  const status = refundStatusSchema.safeParse(params.status).data;
  const page = await serverGet<AdminRefundPage>(`/admin/refunds?${refundsQuery(params, status)}`);
  return (
    <>
      <PageHeader title="Refunds" subtitle="Refunds sent to vendors for merchants' customers. Refund a payment from its detail in Merchants." />
      <RefundsView audience="admin" page={page} status={status} cursor={params.cursor} />
    </>
  );
}

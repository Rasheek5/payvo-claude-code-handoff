import type { Metadata } from 'next';
import { riskQueueQuerySchema, type RiskQueue } from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { PaymentReviewsView } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { canEdit, canView, panelGet, requirePanelSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Confirmations' };

type Search = Promise<{ filter?: string }>;

/**
 * Payments held for review before reaching a vendor. Payvo's risk checks hold them and Payvo
 * approves them; the merchant's team can decline ones it doesn't recognise.
 */
export default async function ConfirmationsPage({ searchParams }: { searchParams: Search }) {
  const me = await requirePanelSession();
  if (!canView(me, 'confirmations')) return <NoAccess module="confirmations" />;
  const filter = riskQueueQuerySchema.shape.filter.safeParse((await searchParams).filter).data ?? 'pending';
  const queue = await panelGet<RiskQueue>(`/merchant/risk-reviews?filter=${filter}`);
  return (
    <>
      <PageHeader
        title="Confirmations"
        subtitle="Payments held for review before they reach a vendor. Payvo approves them; decline any you don't recognise."
      />
      <PaymentReviewsView audience="merchant" queue={queue} filter={filter} editable={canEdit(me, 'confirmations')} />
    </>
  );
}

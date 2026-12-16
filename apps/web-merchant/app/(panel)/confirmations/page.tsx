import type { Metadata } from 'next';
import Link from 'next/link';
import { riskQueueQuerySchema, type RiskQueue, type RiskRuleView } from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { PaymentReviewsView, RiskRulesView } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { canEdit, canView, panelGet, requirePanelSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Confirmations' };

type Search = Promise<{ tab?: string; filter?: string }>;

/**
 * Payments held for review before they reach a vendor, and the merchant's own risk rules. The
 * merchant approves holds its own rules made; Payvo approves holds from its risk checks.
 */
export default async function ConfirmationsPage({ searchParams }: { searchParams: Search }) {
  const me = await requirePanelSession();
  if (!canView(me, 'confirmations')) return <NoAccess module="confirmations" />;
  const params = await searchParams;
  const tab = params.tab === 'rules' ? 'rules' : 'payments';
  const editable = canEdit(me, 'confirmations');
  return (
    <>
      <PageHeader
        title="Confirmations"
        subtitle="Payments held for review before they reach a vendor, and the rules that hold them."
      />
      <nav className="tabs" aria-label="Confirmations">
        <Link href="/confirmations" className={`tab${tab === 'payments' ? ' active' : ''}`} aria-current={tab === 'payments' ? 'page' : undefined}>
          Payments
        </Link>
        <Link href="/confirmations?tab=rules" className={`tab${tab === 'rules' ? ' active' : ''}`} aria-current={tab === 'rules' ? 'page' : undefined}>
          Rules
        </Link>
      </nav>
      {tab === 'rules' ? <Rules editable={editable} /> : <Payments filter={params.filter} editable={editable} />}
    </>
  );
}

async function Payments({ filter: raw, editable }: { filter?: string; editable: boolean }) {
  const filter = riskQueueQuerySchema.shape.filter.safeParse(raw).data ?? 'pending';
  const queue = await panelGet<RiskQueue>(`/merchant/risk-reviews?filter=${filter}`);
  return <PaymentReviewsView audience="merchant" queue={queue} filter={filter} editable={editable} />;
}

async function Rules({ editable }: { editable: boolean }) {
  const rules = await panelGet<RiskRuleView[]>('/merchant/risk-rules');
  return (
    <>
      <p className="card-sub card-note">
        Your rules run on every new payment alongside Payvo&apos;s own risk checks. You approve payments your
        rules hold; Payvo reviews payments its checks hold.
      </p>
      <RiskRulesView endpoint="/merchant/risk-rules" rules={rules} editable={editable} emptyText="No rules of your own yet." />
    </>
  );
}

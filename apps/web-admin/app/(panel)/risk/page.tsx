import type { Metadata } from 'next';
import type { RiskRuleView } from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';
import { RiskRulesView } from '@payvo/ui/views';

export const metadata: Metadata = { title: 'Risk Rules' };

/**
 * Risk rules (owner decision 2026-12-13): a matching payment is held for review in
 * Confirmations → Payments before it reaches a vendor, or blocked outright.
 */
export default async function RiskPage() {
  const me = await requireSession();
  if (!canView(me, 'risk')) return <NoAccess module="risk" />;
  const rules = await serverGet<RiskRuleView[]>('/admin/risk-rules');
  return (
    <>
      <PageHeader
        title="Risk Rules"
        subtitle="Hold or block new payments that match. A payment's score is the sum of the rules it matches."
      />
      <RiskRulesView endpoint="/admin/risk-rules" rules={rules} editable={canEdit(me, 'risk')} />
    </>
  );
}

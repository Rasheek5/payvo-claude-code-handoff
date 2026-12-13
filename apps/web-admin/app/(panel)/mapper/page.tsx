import type { Metadata } from 'next';
import type { RoutingRuleView, VendorSummary } from '@payvo/schemas';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';
import { MapperView } from './MapperView';

export const metadata: Metadata = { title: 'Mapper' };

export default async function MapperPage() {
  const me = await requireSession();
  if (!canView(me, 'mapper')) return <NoAccess module="mapper" />;
  // Vendor names are needed for the rule form; the vendors list itself is behind vendors:view.
  const [rules, vendors] = await Promise.all([
    serverGet<RoutingRuleView[]>('/admin/routing/rules'),
    canView(me, 'vendors') ? serverGet<VendorSummary[]>('/admin/vendors') : Promise.resolve([]),
  ]);
  return (
    <MapperView
      rules={rules}
      vendors={vendors}
      editable={canEdit(me, 'mapper') && canView(me, 'vendors')}
    />
  );
}

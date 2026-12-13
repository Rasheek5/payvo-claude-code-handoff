import type { Metadata } from 'next';
import Link from 'next/link';
import {
  INVOICE_FILTERS,
  type BillableMerchant,
  type InvoiceFilter,
  type InvoiceView,
  type PlanView,
  type SubscriptionList,
} from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';
import { InvoicesView } from './InvoicesView';
import { SubscriptionsView } from './SubscriptionsView';

export const metadata: Metadata = { title: 'Subscriptions' };

type Search = Promise<{ tab?: string; status?: string; merchant?: string }>;

/**
 * Subscriptions (payvo-admin-v3 #panel-subscriptions + docs/03 §1): MRR, plan cards, the
 * subscriptions table and Payvo's invoices to merchants (owner decision 2026-12-13: invoices
 * with a pay link, local-currency prices, reminders then Past Due).
 */
export default async function SubscriptionsPage({ searchParams }: { searchParams: Search }) {
  const me = await requireSession();
  if (!canView(me, 'subscriptions')) return <NoAccess module="subscriptions" />;
  const editable = canEdit(me, 'subscriptions');
  const params = await searchParams;
  const tab = params.tab === 'invoices' ? 'invoices' : 'subscriptions';

  return (
    <>
      <PageHeader title="Subscriptions" subtitle="Manage merchant billing plans and MRR." />
      <nav className="tabs" aria-label="Billing">
        <Link
          href="/subscriptions"
          className={`tab${tab === 'subscriptions' ? ' active' : ''}`}
          aria-current={tab === 'subscriptions' ? 'page' : undefined}
        >
          Subscriptions
        </Link>
        <Link
          href="/subscriptions?tab=invoices"
          className={`tab${tab === 'invoices' ? ' active' : ''}`}
          aria-current={tab === 'invoices' ? 'page' : undefined}
        >
          Invoices
        </Link>
      </nav>
      {tab === 'invoices' ? (
        <Invoices status={params.status} merchantId={params.merchant} editable={editable} />
      ) : (
        <Subscriptions editable={editable} />
      )}
    </>
  );
}

async function Subscriptions({ editable }: { editable: boolean }) {
  const [plans, list, billable] = await Promise.all([
    serverGet<PlanView[]>('/admin/plans'),
    serverGet<SubscriptionList>('/admin/subscriptions'),
    editable
      ? serverGet<BillableMerchant[]>('/admin/subscriptions/billable-merchants')
      : Promise.resolve([]),
  ]);
  return <SubscriptionsView plans={plans} list={list} billable={billable} editable={editable} />;
}

async function Invoices({
  status: raw,
  merchantId,
  editable,
}: {
  status?: string;
  merchantId?: string;
  editable: boolean;
}) {
  const status = INVOICE_FILTERS.find((f) => f === raw) as InvoiceFilter | undefined;
  const query = new URLSearchParams();
  if (status) query.set('status', status);
  if (merchantId && /^[A-Za-z0-9_-]{1,40}$/.test(merchantId)) query.set('merchantId', merchantId);
  const invoices = await serverGet<InvoiceView[]>(`/admin/invoices?${query}`);
  return (
    <InvoicesView
      invoices={invoices}
      status={status ?? null}
      merchantId={query.get('merchantId')}
      editable={editable}
    />
  );
}

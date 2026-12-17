import type { Metadata } from 'next';
import Link from 'next/link';
import {
  COUNTRY_CURRENCY,
  SANDBOX_TIPS,
  type MerchantAccountList,
  type MerchantSummary,
  type WebhookEndpointView,
} from '@payvo/schemas';
import { Alert, Card, EmptyState, PageHeader } from '@payvo/ui';
import { SelectNav, TestCheckoutCard, TestWebhookCard } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Dev Sandbox' };

type Search = Promise<{ merchant?: string; checkout?: string }>;

/**
 * Dev Sandbox for staff: the merchant's own sandbox tools, run for a chosen merchant (e.g. to
 * reproduce an integration problem). Test mode only, and audited in the merchant's log.
 */
export default async function SandboxPage({ searchParams }: { searchParams: Search }) {
  const me = await requireSession();
  if (!canView(me, 'sandbox')) return <NoAccess module="sandbox" />;
  if (!canView(me, 'merchants')) return <NoAccess module="merchants" />;
  const { merchant: requested, checkout } = await searchParams;

  const merchants = await serverGet<MerchantSummary[]>('/admin/merchants');
  const merchant =
    merchants.find((m) => m.id === requested) ?? merchants.find((m) => m.status === 'APPROVED') ?? merchants[0];

  const header = (
    <PageHeader
      title="Dev Sandbox"
      subtitle="Create test checkouts and send test webhooks for a merchant. Nothing here moves real money."
      actions={
        merchant && (
          <SelectNav
            label="Merchant"
            value={merchant.id}
            options={merchants.map((m) => ({ value: m.id, label: m.legalName, href: `/sandbox?merchant=${encodeURIComponent(m.id)}` }))}
          />
        )
      }
    />
  );
  if (!merchant) {
    return (
      <>
        {header}
        <EmptyState icon="⌘" title="No merchants yet">
          Invite a merchant on <Link href="/merchants">Merchants</Link> to try their integration here.
        </EmptyState>
      </>
    );
  }

  const mid = encodeURIComponent(merchant.id);
  const editable = canEdit(me, 'sandbox');
  const [accounts, endpoints] = await Promise.all([
    editable ? serverGet<MerchantAccountList>(`/admin/merchants/${mid}/accounts`) : null,
    canView(me, 'webhooks') ? serverGet<WebhookEndpointView[]>(`/admin/merchants/${mid}/webhook-endpoints`) : [],
  ]);
  const endpoint = `/admin/sandbox/merchants/${mid}`;

  return (
    <>
      {header}
      {checkout === 'success' && <Alert tone="ok">The test checkout finished and returned here.</Alert>}
      {checkout === 'canceled' && <Alert tone="info">The test checkout was cancelled and returned here.</Alert>}
      {editable && accounts ? (
        <div key={merchant.id}>
          <TestCheckoutCard
            endpoint={endpoint}
            accounts={accounts.data.map((a) => ({ id: a.id, name: a.name }))}
            currency={COUNTRY_CURRENCY[merchant.country]}
          />
          <TestWebhookCard
            endpoint={endpoint}
            endpoints={endpoints.filter((e) => e.mode === 'test')}
            webhooksHref={`/merchants/${mid}?tab=webhooks`}
          />
        </div>
      ) : (
        <Alert tone="info">Your role can view the Dev Sandbox but not create test data.</Alert>
      )}
      <Card title="Testing guide">
        <div className="card-body">
          <ul className="guide-list">
            {SANDBOX_TIPS.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
          <p className="td-sub">
            What you create here is test data on {merchant.legalName}&apos;s account and shows in their Audit Log as
            done by Payvo. Payments: <Link href={`/merchants/${mid}?tab=payments&mode=test`}>{merchant.legalName} → Payments</Link>
          </p>
        </div>
      </Card>
    </>
  );
}

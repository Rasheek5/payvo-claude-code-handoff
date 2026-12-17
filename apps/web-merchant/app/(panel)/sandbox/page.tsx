import type { Metadata } from 'next';
import Link from 'next/link';
import { COUNTRY_CURRENCY, SANDBOX_TIPS, type Country, type MerchantAccountOption, type WebhookEndpointView } from '@payvo/schemas';
import { Alert, Card, PageHeader } from '@payvo/ui';
import { TestCheckoutCard, TestWebhookCard } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { canEdit, canView, panelGet, requirePanelSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Dev Sandbox' };

type Search = Promise<{ checkout?: string }>;

/**
 * Dev Sandbox: try the integration in test mode, on Payvo's test processor. A test checkout goes
 * through the same API path as a test key; a test event goes to one test-mode endpoint.
 */
export default async function SandboxPage({ searchParams }: { searchParams: Search }) {
  const me = await requirePanelSession();
  if (!canView(me, 'sandbox')) return <NoAccess module="sandbox" />;
  const editable = canEdit(me, 'sandbox');
  const { checkout } = await searchParams;
  const [accounts, endpoints] = await Promise.all([
    editable ? panelGet<MerchantAccountOption[]>('/merchant/api-keys/accounts') : Promise.resolve([]),
    canView(me, 'webhooks') ? panelGet<WebhookEndpointView[]>('/merchant/webhooks/endpoints') : Promise.resolve([]),
  ]);
  const currency = COUNTRY_CURRENCY[me.merchant.country as Country];

  return (
    <>
      <PageHeader title="Dev Sandbox" subtitle="Try your integration in test mode. Nothing here moves real money." />
      {checkout === 'success' && <Alert tone="ok">The test checkout finished and returned to your success URL.</Alert>}
      {checkout === 'canceled' && <Alert tone="info">The customer cancelled the test checkout and returned to your cancel URL.</Alert>}
      {editable ? (
        <>
          <TestCheckoutCard endpoint="/merchant/sandbox" accounts={accounts} currency={currency} />
          <TestWebhookCard endpoint="/merchant/sandbox" endpoints={endpoints.filter((e) => e.mode === 'test')} webhooksHref="/webhooks" />
        </>
      ) : (
        <Alert tone="info">Ask your account Owner for Dev Sandbox edit access to create test checkouts and send test events.</Alert>
      )}
      <Card title="Testing guide">
        <div className="card-body">
          <ul className="guide-list">
            {SANDBOX_TIPS.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
          <p className="td-sub">
            Keys: <Link href="/api-keys">API Keys</Link> · Endpoints and deliveries: <Link href="/webhooks">Webhooks</Link> · Test payments:{' '}
            <Link href="/live?mode=test">Live Activity</Link>
          </p>
        </div>
      </Card>
    </>
  );
}

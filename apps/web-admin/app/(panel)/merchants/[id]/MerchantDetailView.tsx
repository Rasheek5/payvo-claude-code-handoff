'use client';
import Link from 'next/link';
import type {
  AdminPaymentPage,
  MerchantApiKeyView,
  MerchantDetail,
  PaymentMode,
  PaymentStatus,
  WebhookEndpointView,
} from '@payvo/schemas';
import { Toast, initials, useToast } from '@payvo/ui';
import { MerchantStatusPill } from '@/components/MerchantStatusPill';
import type { RefundAccess } from '@/components/PaymentModal';
import { ApiKeysTab } from './tabs/ApiKeysTab';
import { OverviewTab } from './tabs/OverviewTab';
import { PaymentsTab } from './tabs/PaymentsTab';
import { WebhooksTab } from './tabs/WebhooksTab';
import { MERCHANT_TABS, type MerchantTab } from './tabs';

export type PaymentFilters = { mode?: PaymentMode; status?: PaymentStatus; cursor?: string };

/** What the server page loaded for the active tab. */
export type TabData =
  | { tab: 'overview' }
  | { tab: 'payments'; filters: PaymentFilters; page: AdminPaymentPage; refunds: RefundAccess }
  | { tab: 'api-keys'; keys: MerchantApiKeyView[]; editable: boolean }
  | { tab: 'webhooks'; endpoints: WebhookEndpointView[]; editable: boolean };

export function MerchantDetailView({
  merchant: m,
  tabs,
  data,
}: {
  merchant: MerchantDetail;
  tabs: MerchantTab[];
  data: TabData;
}) {
  const [toast, showToast] = useToast(4000);

  return (
    <>
      <header className="md-head">
        <Link href="/merchants" className="btn btn-default btn-sm">
          ← Back
        </Link>
        <div className="m-ava m-ava-lg" aria-hidden>
          {initials(m.legalName)}
        </div>
        <div>
          <h1 className="md-name">{m.legalName}</h1>
          <div className="md-email">{m.ownerEmail ?? 'No owner yet'}</div>
        </div>
        <div className="md-badges">
          <MerchantStatusPill status={m.status} />
          <span className="mpill mpill-gray">{m.id}</span>
        </div>
      </header>
      <nav className="tabs" aria-label="Merchant sections">
        {MERCHANT_TABS.filter((t) => tabs.includes(t.id)).map((t) => (
          <Link
            key={t.id}
            href={`/merchants/${m.id}?tab=${t.id}`}
            className={`tab${t.id === data.tab ? ' active' : ''}`}
            aria-current={t.id === data.tab ? 'page' : undefined}
            replace
            scroll={false}
          >
            {t.label}
            {t.id === 'payments' && <span className="tab-count">{m.stats.payments}</span>}
          </Link>
        ))}
      </nav>

      {data.tab === 'overview' && <OverviewTab merchant={m} />}
      {data.tab === 'payments' && (
        <PaymentsTab
          merchantId={m.id}
          page={data.page}
          filters={data.filters}
          refunds={data.refunds}
        />
      )}
      {data.tab === 'api-keys' && (
        <ApiKeysTab merchant={m} keys={data.keys} editable={data.editable} notify={showToast} />
      )}
      {data.tab === 'webhooks' && (
        <WebhooksTab
          merchantId={m.id}
          endpoints={data.endpoints}
          editable={data.editable}
          notify={showToast}
        />
      )}
      <Toast message={toast} />
    </>
  );
}

'use client';
import Link from 'next/link';
import type {
  AdminPaymentPage,
  MerchantAccountList,
  MerchantAccountOption,
  MerchantApiKeyView,
  MerchantDetail,
  PaymentMode,
  PaymentStatus,
  WebhookEndpointView,
} from '@payvo/schemas';
import { Toast, initials, useToast } from '@payvo/ui';
import { MerchantKeysCard, WebhookEndpointsCard } from '@payvo/ui/views';
import { MerchantStatusPill } from '@/components/MerchantStatusPill';
import type { RefundAccess } from '@/components/PaymentModal';
import { AccountsTab } from './tabs/AccountsTab';
import { OverviewTab } from './tabs/OverviewTab';
import { PaymentsTab } from './tabs/PaymentsTab';
import { MERCHANT_TABS, type MerchantTab } from './tabs';

export type PaymentFilters = {
  mode?: PaymentMode;
  status?: PaymentStatus;
  accountId?: string;
  cursor?: string;
};

/** What the server page loaded for the active tab. */
export type TabData =
  | { tab: 'overview' }
  | {
      tab: 'payments';
      filters: PaymentFilters;
      page: AdminPaymentPage;
      accounts: MerchantAccountOption[];
      refunds: RefundAccess;
    }
  | { tab: 'accounts'; list: MerchantAccountList; editable: boolean }
  | { tab: 'api-keys'; keys: MerchantApiKeyView[]; accounts: MerchantAccountOption[]; editable: boolean }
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
            {t.id === 'accounts' && <span className="tab-count">{m.accountCount}</span>}
          </Link>
        ))}
      </nav>

      {data.tab === 'overview' && <OverviewTab merchant={m} />}
      {data.tab === 'payments' && (
        <PaymentsTab
          merchantId={m.id}
          page={data.page}
          filters={data.filters}
          accounts={data.accounts}
          refunds={data.refunds}
        />
      )}
      {data.tab === 'accounts' && (
        <AccountsTab merchant={m} list={data.list} editable={data.editable} notify={showToast} />
      )}
      {data.tab === 'api-keys' && (
        <MerchantKeysCard
          audience="admin"
          endpoint={`/admin/merchants/${m.id}/api-keys`}
          owner={m.legalName}
          keys={data.keys}
          accounts={data.accounts}
          liveAllowed={m.status === 'APPROVED'}
          editable={data.editable}
          notify={showToast}
        />
      )}
      {data.tab === 'webhooks' && (
        <WebhookEndpointsCard
          endpoint={`/admin/merchants/${m.id}/webhook-endpoints`}
          deliveriesHref={`/webhooks?merchantId=${m.id}`}
          endpoints={data.endpoints}
          editable={data.editable}
          notify={showToast}
        />
      )}
      <Toast message={toast} />
    </>
  );
}

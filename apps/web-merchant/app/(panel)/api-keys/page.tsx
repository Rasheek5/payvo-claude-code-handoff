import type { Metadata } from 'next';
import type { MerchantAccountOption, MerchantApiKeyView } from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { MerchantKeysCard } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { canEdit, canView, panelGet, requirePanelSession } from '@/lib/session';

export const metadata: Metadata = { title: 'API Keys' };

/** The merchant's secret keys for the Payvo API; roles with edit access issue and revoke them. */
export default async function ApiKeysPage() {
  const me = await requirePanelSession();
  if (!canView(me, 'apiKeys')) return <NoAccess module="apiKeys" />;
  const [keys, accounts] = await Promise.all([
    panelGet<MerchantApiKeyView[]>('/merchant/api-keys'),
    panelGet<MerchantAccountOption[]>('/merchant/api-keys/accounts'),
  ]);
  return (
    <>
      <PageHeader
        title="API Keys"
        subtitle="Your server authenticates to Payvo with these. Each secret is shown once, when you create it."
      />
      <MerchantKeysCard
        audience="merchant"
        endpoint="/merchant/api-keys"
        owner={me.merchant.legalName}
        keys={keys}
        accounts={accounts}
        liveAllowed
        editable={canEdit(me, 'apiKeys')}
      />
    </>
  );
}

import type { Metadata } from 'next';
import type { ApiKeySummary } from '@payvo/schemas';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';
import { ApiKeysView } from './ApiKeysView';

export const metadata: Metadata = { title: 'API Keys' };

export default async function ApiKeysPage() {
  const me = await requireSession();
  if (!canView(me, 'apiKeys')) return <NoAccess module="apiKeys" />;
  const keys = await serverGet<ApiKeySummary[]>('/admin/api-keys');

  return (
    <>
      <ApiKeysView keys={keys} editable={canEdit(me, 'apiKeys')} />
    </>
  );
}

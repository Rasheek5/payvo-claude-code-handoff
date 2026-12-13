import type { Metadata } from 'next';
import type { ApplicationDetail } from '@payvo/schemas';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, requireSession } from '@/lib/session';
import { ApplicationReview } from './ApplicationReview';

export const metadata: Metadata = { title: 'Application review' };

/** Applications hold ID numbers, bank details and identity documents: reviewers (edit) only. */
export default async function ApplicationPage({
  params,
}: {
  params: Promise<{ merchantId: string }>;
}) {
  const me = await requireSession();
  if (!canEdit(me, 'confirmations')) return <NoAccess module="confirmations" />;
  const { merchantId } = await params;
  const app = await serverGet<ApplicationDetail>(
    `/admin/applications/${encodeURIComponent(merchantId)}`,
  );
  return <ApplicationReview app={app} />;
}

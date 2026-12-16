import type { Metadata } from 'next';
import Link from 'next/link';
import {
  applicationListQuerySchema,
  type ApplicationList,
  riskQueueQuerySchema,
  type ApplicationStatus,
  type RiskQueue,
} from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';
import { ApplicationCard } from './ApplicationCard';
import { AdminPaymentReviews } from './AdminPaymentReviews';

export const metadata: Metadata = { title: 'Confirmations' };

const FILTERS: { status: ApplicationStatus; label: string }[] = [
  { status: 'PENDING_REVIEW', label: '⏳ Pending Review' },
  { status: 'REJECTED', label: '✕ Changes Requested' },
  { status: 'APPROVED', label: '✓ Approved' },
];

type Search = Promise<{ tab?: string; status?: string; filter?: string }>;

/**
 * Confirmations (payvo-admin-v3 #panel-confirmations). Two tabs (owner decision 2026-12-13):
 * merchant Applications and Payments held by a risk rule (Phase 8).
 */
export default async function ConfirmationsPage({ searchParams }: { searchParams: Search }) {
  const me = await requireSession();
  if (!canView(me, 'confirmations')) return <NoAccess module="confirmations" />;
  const params = await searchParams;
  const tab = params.tab === 'payments' ? 'payments' : 'applications';

  return (
    <>
      <PageHeader
        title="Confirmations"
        subtitle="Review merchant applications and flagged payments."
      />
      <nav className="tabs" aria-label="Confirmation queues">
        <Link
          href="/confirmations"
          className={`tab${tab === 'applications' ? ' active' : ''}`}
          aria-current={tab === 'applications' ? 'page' : undefined}
        >
          Applications
        </Link>
        <Link
          href="/confirmations?tab=payments"
          className={`tab${tab === 'payments' ? ' active' : ''}`}
          aria-current={tab === 'payments' ? 'page' : undefined}
        >
          Payments
        </Link>
      </nav>
      {tab === 'payments' ? (
        <Payments filter={params.filter} editable={canEdit(me, 'confirmations')} />
      ) : (
        <Applications status={params.status} />
      )}
    </>
  );
}

async function Applications({ status: raw }: { status?: string }) {
  const { status } = applicationListQuerySchema.parse({
    status: FILTERS.some((f) => f.status === raw) ? raw : undefined,
  });
  const { stats, data } = await serverGet<ApplicationList>(`/admin/applications?status=${status}`);
  const oldest = status === 'PENDING_REVIEW' ? data[0]?.submittedAt : undefined;
  const waitingDays = oldest ? Math.floor((Date.now() - Date.parse(oldest)) / 86_400_000) : null;

  return (
    <>
      <div className="g4">
        <div className="sc">
          <div className="sc-label">Pending Review</div>
          <div className="sc-val amber">{stats.pending}</div>
        </div>
        <div className="sc">
          <div className="sc-label">Oldest Waiting</div>
          <div className="sc-val violet">{waitingDays === null ? '—' : `${waitingDays}d`}</div>
        </div>
        <div className="sc">
          <div className="sc-label">Approved (30 days)</div>
          <div className="sc-val green">{stats.approvedLast30Days}</div>
        </div>
        <div className="sc">
          <div className="sc-label">Rejected (30 days)</div>
          <div className="sc-val red">{stats.rejectedLast30Days}</div>
        </div>
      </div>
      <div className="filters" role="group" aria-label="Filter applications">
        {FILTERS.map((f) => (
          <Link
            key={f.status}
            href={
              f.status === 'PENDING_REVIEW' ? '/confirmations' : `/confirmations?status=${f.status}`
            }
            className={`fbtn${f.status === status ? ' active' : ''}`}
            aria-current={f.status === status ? 'true' : undefined}
          >
            {f.label}
            {f.status === 'PENDING_REVIEW' ? ` (${stats.pending})` : ''}
          </Link>
        ))}
      </div>
      {data.length === 0 ? (
        <div className="conf-empty">
          {status === 'PENDING_REVIEW'
            ? 'No applications waiting for review.'
            : 'No applications here yet.'}
        </div>
      ) : (
        data.map((a) => <ApplicationCard key={a.merchantId} application={a} />)
      )}
    </>
  );
}

async function Payments({ filter: raw, editable }: { filter?: string; editable: boolean }) {
  const { filter } = riskQueueQuerySchema.parse({
    filter: riskQueueQuerySchema.shape.filter.safeParse(raw).data,
  });
  const queue = await serverGet<RiskQueue>(`/admin/risk-reviews?filter=${filter}`);
  return <AdminPaymentReviews queue={queue} filter={filter} editable={editable} />;
}

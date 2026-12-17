import type { Metadata } from 'next';
import Link from 'next/link';
import {
  applicationListQuerySchema,
  profileChangeListQuerySchema,
  type ApplicationList,
  type ProfileChangeList,
  riskQueueQuerySchema,
  type ApplicationStatus,
  type AutoApproveSettings,
  type RiskQueue,
} from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';
import { ApplicationCard } from './ApplicationCard';
import { AdminPaymentReviews } from './AdminPaymentReviews';
import { AutoApproveBar } from './AutoApproveBar';
import { ProfileChangeCard } from './ProfileChangeCard';

export const metadata: Metadata = { title: 'Confirmations' };

const FILTERS: { status: ApplicationStatus; label: string }[] = [
  { status: 'PENDING_REVIEW', label: '⏳ Pending Review' },
  { status: 'REJECTED', label: '✕ Changes Requested' },
  { status: 'APPROVED', label: '✓ Approved' },
];

type Search = Promise<{ tab?: string; status?: string; filter?: string }>;

/**
 * Confirmations (payvo-admin-v3 #panel-confirmations). Tabs: merchant Applications, Payments
 * held by a risk rule (Phase 8), and merchants' Business Profile changes.
 */
export default async function ConfirmationsPage({ searchParams }: { searchParams: Search }) {
  const me = await requireSession();
  if (!canView(me, 'confirmations')) return <NoAccess module="confirmations" />;
  const params = await searchParams;
  const tab = params.tab === 'payments' || params.tab === 'profile' ? params.tab : 'applications';
  const editable = canEdit(me, 'confirmations');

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
        <Link
          href="/confirmations?tab=profile"
          className={`tab${tab === 'profile' ? ' active' : ''}`}
          aria-current={tab === 'profile' ? 'page' : undefined}
        >
          Profile changes
        </Link>
      </nav>
      {tab === 'payments' && <Payments filter={params.filter} editable={editable} policyEditable={canEdit(me, 'risk')} />}
      {tab === 'profile' && <ProfileChanges status={params.status} editable={editable} />}
      {tab === 'applications' && <Applications status={params.status} />}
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

async function Payments({ filter: raw, editable, policyEditable }: { filter?: string; editable: boolean; policyEditable: boolean }) {
  const { filter } = riskQueueQuerySchema.parse({
    filter: riskQueueQuerySchema.shape.filter.safeParse(raw).data,
  });
  const [queue, autoApprove] = await Promise.all([
    serverGet<RiskQueue>(`/admin/risk-reviews?filter=${filter}`),
    serverGet<AutoApproveSettings>('/admin/risk-settings/auto-approve'),
  ]);
  return (
    <>
      <AutoApproveBar settings={autoApprove} editable={policyEditable} />
      <AdminPaymentReviews queue={queue} filter={filter} editable={editable} />
    </>
  );
}

const PROFILE_FILTERS = [
  { status: 'pending', label: '⏳ Waiting' },
  { status: 'approved', label: '✓ Approved' },
  { status: 'rejected', label: '✕ Turned down' },
] as const;

async function ProfileChanges({ status: raw, editable }: { status?: string; editable: boolean }) {
  const { status } = profileChangeListQuerySchema.parse({ status: PROFILE_FILTERS.some((f) => f.status === raw) ? raw : undefined });
  const { stats, data } = await serverGet<ProfileChangeList>(`/admin/profile-changes?status=${status}`);
  return (
    <>
      <div className="filters" role="group" aria-label="Filter profile changes">
        {PROFILE_FILTERS.map((f) => (
          <Link
            key={f.status}
            href={`/confirmations?tab=profile${f.status === 'pending' ? '' : `&status=${f.status}`}`}
            className={`fbtn${f.status === status ? ' active' : ''}`}
            aria-current={f.status === status ? 'true' : undefined}
          >
            {f.label}
            {f.status === 'pending' ? ` (${stats.pending})` : ''}
          </Link>
        ))}
      </div>
      {data.length === 0 ? (
        <div className="conf-empty">{status === 'pending' ? 'No profile changes waiting for review.' : 'None here yet.'}</div>
      ) : (
        data.map((c) => <ProfileChangeCard key={c.id} change={c} editable={editable} />)
      )}
    </>
  );
}

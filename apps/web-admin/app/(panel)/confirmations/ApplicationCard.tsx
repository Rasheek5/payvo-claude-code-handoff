import Link from 'next/link';
import {
  COUNTRY_FLAGS,
  COUNTRY_NAMES,
  PLANS,
  type ApplicationSummary,
  type MerchantStatus,
} from '@payvo/schemas';
import { formatRelative } from '@payvo/ui';
import { MerchantStatusPill } from '@/components/MerchantStatusPill';

const planName = (id: ApplicationSummary['planId']) =>
  id === 'custom'
    ? 'Custom plan'
    : (PLANS.find((p) => p.id === id)?.name ?? '—') + (id ? ' plan' : '');

/** One application in the queue (prototype .conf-card). Decisions are made on the review page. */
export function ApplicationCard({ application: a }: { application: ApplicationSummary }) {
  const flagged = a.websiteIssues > 0;
  const when = a.status === 'PENDING_REVIEW' ? a.submittedAt : (a.decidedAt ?? a.submittedAt);
  return (
    <div className={`conf-card${flagged ? ' hi-risk' : ''}`}>
      <div className="conf-amt mono">
        {a.reference}
        <div className="conf-amt-sub">{when ? formatRelative(when) : '—'}</div>
      </div>
      <div className="conf-meta">
        <div className="conf-merch">
          {a.legalName}
          {a.status !== 'PENDING_REVIEW' && (
            <MerchantStatusPill status={a.status as MerchantStatus} />
          )}
          {flagged && (
            <span className="badge b-red">
              {a.websiteIssues} website issue{a.websiteIssues > 1 ? 's' : ''}
            </span>
          )}
        </div>
        <div className="conf-detail">
          {COUNTRY_FLAGS[a.country]} {COUNTRY_NAMES[a.country]} ·{' '}
          {a.industry ?? 'Industry not given'} · {planName(a.planId)} · {a.documents} document
          {a.documents === 1 ? '' : 's'}
        </div>
      </div>
      <div className="conf-actions">
        <Link
          className="btn btn-default btn-sm"
          href={`/confirmations/applications/${a.merchantId}`}
        >
          🔍 Review
        </Link>
      </div>
    </div>
  );
}

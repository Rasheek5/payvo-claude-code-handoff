'use client';
import type { ReactNode } from 'react';
import {
  COUNTRY_FLAGS,
  COUNTRY_NAMES,
  KYC_DOCUMENTS,
  ONBOARDING_STEPS,
  PAYMENT_METHOD_INFO,
  CUSTOM_PLAN_CHOICE,
  countrySchema,
  type KycFileView,
  type OnboardingView,
  type PaymentMethod,
  type WebsiteVerification,
} from '@payvo/schemas';
import { InfoBox } from '../labels';
import { hostOf, maskTail, type Drafts, type InputStep } from '../model';
import { planPriceLabel } from './PlanStep';

const stepIndex = (id: InputStep) => ONBOARDING_STEPS.findIndex((s) => s.id === id);

interface Props {
  drafts: Drafts;
  view: OnboardingView;
  declared: boolean;
  onDeclare: (v: boolean) => void;
  goTo: (index: number) => void;
}

export function ReviewStep({ drafts, view, declared, onDeclare, goTo }: Props) {
  const b = drafts.business;
  const dirs = drafts.directors.directors;
  const primaryDir = dirs.find((d) => d.primary) ?? dirs[0];
  const bank = drafts.bank.accounts.find((a) => a.primary) ?? drafts.bank.accounts[0];
  const plan = view.plans.find((p) => p.id === drafts.plan.planId);
  const custom = drafts.plan.planId === CUSTOM_PLAN_CHOICE;
  const country = countrySchema.safeParse(b.country);

  const section = (id: InputStep, title: string, children: ReactNode) => (
    <ReviewSection
      title={title}
      incomplete={!view.steps[id].complete}
      onEdit={() => goTo(stepIndex(id))}
    >
      {children}
    </ReviewSection>
  );

  return (
    <>
      {section(
        'business',
        'Business Details',
        <>
          <F label="Legal Name">{b.legalName}</F>
          <F label="Reg Number" mono>
            {b.registrationNumber}
          </F>
          <F label="Entity Type">{b.entityType}</F>
          <F label="Country">
            {country.success
              ? `${COUNTRY_FLAGS[country.data]} ${COUNTRY_NAMES[country.data]}`
              : undefined}
          </F>
          <F label="Industry">{b.industry}</F>
          <F label="Website" mono>
            {b.website ? hostOf(b.website) : undefined}
          </F>
        </>,
      )}

      {section(
        'directors',
        dirs.length > 1 ? `Directors / UBOs (${dirs.length})` : 'Director / UBO',
        <>
          <F label="Name">
            {primaryDir?.firstName
              ? `${primaryDir.firstName} ${primaryDir.lastName ?? ''}`
              : undefined}
          </F>
          <F label="Role">{primaryDir?.role}</F>
          <F label="Nationality">{primaryDir?.nationality}</F>
          <F label="Ownership">
            {primaryDir?.ownership !== undefined && primaryDir.ownership !== ''
              ? `${primaryDir.ownership}%`
              : undefined}
          </F>
          <F label="ID Type">{primaryDir?.idType}</F>
          <F label="ID Number" mono>
            {primaryDir?.idNumber ? maskTail(primaryDir.idNumber) : undefined}
          </F>
        </>,
      )}

      {section(
        'documents',
        'KYC Documents',
        <>
          {KYC_DOCUMENTS.map((d) => (
            <DocField
              key={d.type}
              name={d.name}
              required={d.required}
              files={view.files.filter((f) => f.documentType === d.type)}
            />
          ))}
        </>,
      )}

      {section(
        'plan',
        'Subscription Plan',
        <>
          <F label="Selected Plan">
            {custom
              ? 'Custom Plan (quote requested)'
              : plan
                ? `${plan.name} Plan`
                : undefined}
          </F>
          <F label="Billing Cycle">
            {drafts.plan.cycle === 'annual' ? 'Annual' : drafts.plan.cycle ? 'Monthly' : undefined}
          </F>
          <F label="Cost" className="price">
            {custom ? 'To be agreed' : (planPriceLabel(drafts.plan, view.plans) ?? undefined)}
          </F>
          <F label="First Payment" className="muted">
            After account approval
          </F>
        </>,
      )}

      {section(
        'bank',
        'Bank Account',
        <>
          <F label="Bank">{bank?.bankName}</F>
          <F label="Currency">{bank?.currency}</F>
          <F label="Account Number" mono>
            {bank?.accountNumber ? maskTail(bank.accountNumber) : undefined}
          </F>
          <F label="SWIFT" mono>
            {bank?.swift?.toUpperCase()}
          </F>
        </>,
      )}

      {section('website', 'Website Verification', <WebsiteFields website={view.website} />)}

      {section(
        'payments',
        'Payment Configuration',
        <>
          <div className="review-field full">
            <div className="rf-label">Methods Enabled</div>
            {drafts.payments.methods?.length ? (
              <div className="rf-chips">
                {drafts.payments.methods.map((m) => (
                  <span className="rf-chip" key={m}>
                    {PAYMENT_METHOD_INFO[m as PaymentMethod]?.label ?? m}
                  </span>
                ))}
              </div>
            ) : (
              <div className="rf-val muted">—</div>
            )}
          </div>
          <F label="Monthly Volume">{drafts.payments.monthlyVolume}</F>
          <F label="Avg Txn">{drafts.payments.averageTransaction}</F>
        </>,
      )}

      <div className="declaration">
        <label className="decl-label">
          <input type="checkbox" checked={declared} onChange={(e) => onDeclare(e.target.checked)} />
          <span>
            I confirm that all information provided is accurate and complete to the best of my
            knowledge. I authorise Payvo to conduct identity verification and credit checks. I agree
            to the{' '}
            <a href="https://payvo.io/legal/merchant-agreement" target="_blank" rel="noreferrer">
              Merchant Services Agreement
            </a>{' '}
            and{' '}
            <a href="https://payvo.io/legal/privacy" target="_blank" rel="noreferrer">
              Privacy Policy
            </a>
            .
          </span>
        </label>
      </div>

      <InfoBox tone="violet" icon="⏱">
        After submission, our compliance team will review your application within{' '}
        <strong>1–2 business days</strong>. You&apos;ll receive an email when your account is
        approved or if additional information is needed.
      </InfoBox>
    </>
  );
}

function ReviewSection({
  title,
  incomplete,
  onEdit,
  children,
}: {
  title: string;
  incomplete: boolean;
  onEdit: () => void;
  children: ReactNode;
}) {
  return (
    <section className="review-section">
      <div className="review-section-head">
        <h2 className="review-section-title">
          {title}
          {incomplete && <span className="review-missing">· Incomplete</span>}
        </h2>
        <button type="button" className="review-edit-btn" onClick={onEdit}>
          Edit →
        </button>
      </div>
      <div className="review-grid">{children}</div>
    </section>
  );
}

function F({
  label,
  children,
  mono,
  className,
}: {
  label: string;
  children: ReactNode;
  mono?: boolean;
  className?: string;
}) {
  const empty = children === undefined || children === null || children === '';
  return (
    <div className="review-field">
      <div className="rf-label">{label}</div>
      <div
        className={['rf-val', mono && !empty && 'mono', empty ? 'muted' : className]
          .filter(Boolean)
          .join(' ')}
      >
        {empty ? '—' : children}
      </div>
    </div>
  );
}

function DocField({
  name,
  required,
  files,
}: {
  name: string;
  required: boolean;
  files: KycFileView[];
}) {
  if (files.length) {
    return (
      <F label={name} className="ok">
        ✓ Uploaded{files.length > 1 ? ` (${files.length} files)` : ''}
      </F>
    );
  }
  return (
    <F label={name} className={required ? 'warn' : 'muted'}>
      {required ? '✕ Missing' : '— Not uploaded (optional)'}
    </F>
  );
}

function WebsiteFields({ website }: { website: WebsiteVerification | null }) {
  if (!website) {
    return (
      <F label="Checks" className="warn">
        Not run yet
      </F>
    );
  }
  const https = website.results.find((r) => r.id === 'https');
  const pages = website.results.filter((r) => r.id !== 'https' && r.status !== 'manual');
  const missing = pages.filter((r) => r.status === 'fail').length;
  return (
    <>
      <F label="URL" mono>
        {hostOf(website.url)}
      </F>
      <F label="SSL" className={https?.status === 'pass' ? 'ok' : 'warn'}>
        {https?.status === 'pass' ? '✓ Valid' : '✕ Not valid'}
      </F>
      <F label="Required pages" className={missing ? 'warn' : 'ok'}>
        {missing ? `${missing} not found` : '✓ All found'}
      </F>
      <F label="Last checked" className="muted">
        {new Date(website.checkedAt).toLocaleString()}
      </F>
    </>
  );
}

'use client';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  ONBOARDING_STEPS,
  type KycDocumentType,
  type KycFileView,
  type OnboardingView,
} from '@payvo/schemas';
import { Toast, useToast } from '@payvo/ui';
import { api } from '@payvo/ui/auth';
import { onboardingApi } from '@/lib/onboarding-api';
import { ActionBar, Sidebar, Topbar, isInputStep, type StepMark } from './Chrome';
import { InfoBox, StepHeader } from './labels';
import {
  compact,
  errorsOf,
  initialDrafts,
  type DraftStep,
  type Drafts,
  type InputStep,
} from './model';
import { BankStep } from './steps/BankStep';
import { BusinessStep } from './steps/BusinessStep';
import { DirectorsStep } from './steps/DirectorsStep';
import { DocumentsStep } from './steps/DocumentsStep';
import { PaymentsStep } from './steps/PaymentsStep';
import { PlanStep } from './steps/PlanStep';
import { ReviewStep } from './steps/ReviewStep';
import { WebsiteStep } from './steps/WebsiteStep';
import { SuccessOverlay } from './SuccessOverlay';
import { useAutosave } from './useAutosave';

const TOTAL = ONBOARDING_STEPS.length;
const DRAFT_STEPS: readonly DraftStep[] = ['business', 'directors', 'bank', 'plan', 'payments'];
const isDraftStep = (id: string): id is DraftStep =>
  (DRAFT_STEPS as readonly string[]).includes(id);

const SUBTITLES: Record<(typeof ONBOARDING_STEPS)[number]['id'], ReactNode> = {
  business:
    'Tell us about your company. Enter details exactly as they appear on your official registration documents.',
  directors: (
    <>
      Add all directors and UBOs (Ultimate Beneficial Owners) who own <strong>25% or more</strong>{' '}
      of the business. At least one is required.
    </>
  ),
  documents: (
    <>
      Upload all required documents for each category. You can add <strong>multiple files</strong>{' '}
      per document type — e.g. front and back of an ID, or multiple bank statements.
    </>
  ),
  bank: (
    <>
      Add one or more bank accounts for settlement. Mark one as <strong>Primary</strong> — funds
      settle there by default. Additional accounts can be used for specific payment methods or
      currencies.
    </>
  ),
  plan: 'Select the subscription plan that fits your business. You can upgrade or downgrade anytime from your dashboard. No payment needed today — billing starts after your account is approved and goes live.',
  website:
    "We need to verify that your website meets payment processor requirements. Enter your website URL and we'll check it automatically.",
  payments:
    'Choose which payment methods to enable and configure your expected volumes. This helps us route transactions optimally.',
  review: (
    <>
      Review everything before submitting. You can click <strong>Edit</strong> on any section to go
      back and make changes.
    </>
  ),
};
const TITLES: Partial<Record<(typeof ONBOARDING_STEPS)[number]['id'], string>> = {
  directors: 'Directors & Owners',
  documents: 'KYC Documents',
  bank: 'Bank Accounts',
  payments: 'Payment Configuration',
};

/**
 * Merchant onboarding (payvo-onboarding.html). Each step autosaves as a draft; the API says which
 * steps are complete. Errors appear for a step once the merchant tries to continue past it.
 */
export function OnboardingWizard({ initial, email }: { initial: OnboardingView; email: string }) {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const [drafts, setDrafts] = useState<Drafts>(() => initialDrafts(initial));
  const [current, setCurrent] = useState(() => {
    const first = ONBOARDING_STEPS.findIndex(
      (s) => isInputStep(s.id) && !initial.steps[s.id].complete,
    );
    return first === -1 ? TOTAL - 1 : first;
  });
  const [attempted, setAttempted] = useState<Set<InputStep>>(new Set());
  const [declared, setDeclared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [toast, setToast] = useToast();

  const autosave = useAutosave<DraftStep, OnboardingView>(
    useCallback((step, data) => onboardingApi.saveStep(step, data), []),
    useCallback((v: OnboardingView) => setView(v), []),
  );

  const update = <K extends DraftStep>(step: K, draft: Drafts[K]) => {
    setDrafts((d) => ({ ...d, [step]: draft }));
    autosave.schedule(step, compact(draft));
  };

  const refresh = useCallback(async () => {
    const res = await onboardingApi.view();
    if (res.ok) setView(res.data);
  }, []);

  const step = ONBOARDING_STEPS[current]!;
  const errors = isInputStep(step.id) && attempted.has(step.id) ? errorsOf(view, step.id) : {};

  const marks: StepMark[] = ONBOARDING_STEPS.map((s, i) => {
    if (i === current) return 'active';
    if (!isInputStep(s.id)) return '';
    if (view.steps[s.id].complete) return 'done';
    return attempted.has(s.id) ? 'error' : '';
  });
  const completed = useMemo(
    () => Object.values(view.steps).filter((s) => s.complete).length,
    [view.steps],
  );

  function goTo(index: number) {
    setCurrent(index);
    window.scrollTo({ top: 0 });
  }

  /** Saves the step, then moves on if it is complete; otherwise shows what is missing. */
  async function next() {
    if (step.id === 'review') return submit();
    setBusy(true);
    let latest = view;
    if (isDraftStep(step.id)) {
      const res = await autosave.saveNow(step.id, compact(drafts[step.id]));
      if (res && !res.ok) {
        setBusy(false);
        return setToast(res.error.message);
      }
      if (res?.ok) latest = res.data;
    }
    setBusy(false);
    if (!latest.steps[step.id].complete) {
      setAttempted((a) => new Set(a).add(step.id as InputStep));
      return setToast(
        step.id === 'website'
          ? 'Run the website checks to continue'
          : step.id === 'documents'
            ? 'Upload the required documents to continue'
            : 'Please complete the highlighted fields',
      );
    }
    goTo(current + 1);
  }

  async function submit() {
    if (!declared) return setToast('Please read and accept the declaration to submit');
    setBusy(true);
    // Save every step as shown (including untouched defaults, e.g. the preselected plan).
    const saves = await Promise.all(
      DRAFT_STEPS.map((s) => autosave.saveNow(s, compact(drafts[s]))),
    );
    const failed = saves.find((r) => r && !r.ok);
    if (failed && !failed.ok) {
      setBusy(false);
      return setToast(failed.error.message);
    }
    const res = await onboardingApi.submit();
    setBusy(false);
    if (!res.ok) {
      const incomplete = (res.error.issues ?? []).map((i) => i.path).filter(isInputStep);
      if (incomplete.length) {
        setAttempted((a) => new Set([...a, ...incomplete]));
        await refresh();
        return setToast(
          `Complete these steps first: ${incomplete.map((id) => ONBOARDING_STEPS.find((s) => s.id === id)?.name).join(', ')}`,
        );
      }
      return setToast(res.error.message);
    }
    setView(res.data);
    setSubmitted(true);
  }

  async function exit() {
    setExiting(true);
    await Promise.all(DRAFT_STEPS.map((s) => autosave.saveNow(s)));
    await api('POST', '/auth/merchant/logout');
    window.location.assign('/login');
  }

  async function upload(type: KycDocumentType, file: File) {
    const res = await onboardingApi.upload(type, file);
    if (res.ok) await refresh();
    return res;
  }

  async function removeFile(file: KycFileView) {
    const res = await onboardingApi.removeFile(file.id);
    if (!res.ok) return setToast(res.error.message);
    setToast(`${file.fileName} removed`);
    await refresh();
  }

  async function runWebsiteCheck(url: string): Promise<string | null> {
    const res = await onboardingApi.checkWebsite(url);
    if (!res.ok) return res.error.issues?.[0]?.message ?? res.error.message;
    await refresh();
    return null;
  }

  return (
    <div className="onb">
      <Topbar
        merchantName={
          drafts.business.tradingName || drafts.business.legalName || view.merchant.legalName
        }
        onExit={exit}
        exiting={exiting}
      />
      <div className="onb-shell">
        <Sidebar current={current} marks={marks} completed={completed} onSelect={goTo} />
        <div className="form-area">
          <main className="form-scroll">
            <div className="onb-form-wrap">
              <div className="onb-screen" key={step.id}>
                <StepHeader index={current} total={TOTAL} title={TITLES[step.id] ?? step.name}>
                  {SUBTITLES[step.id]}
                </StepHeader>
                {view.review?.decision === 'REJECTED' && (
                  <InfoBox tone="amber" icon="⚠">
                    <strong>Changes requested by our compliance team.</strong> Update your
                    application and submit it again.
                    {view.review.reason && <span className="reason">{view.review.reason}</span>}
                  </InfoBox>
                )}
                {step.id === 'business' && (
                  <BusinessStep
                    draft={drafts.business}
                    errors={errors}
                    onChange={(d) => update('business', d)}
                  />
                )}
                {step.id === 'directors' && (
                  <DirectorsStep
                    draft={drafts.directors}
                    errors={errors}
                    onChange={(d) => update('directors', d)}
                    toast={setToast}
                  />
                )}
                {step.id === 'documents' && (
                  <DocumentsStep
                    files={view.files}
                    errors={errors}
                    upload={upload}
                    remove={removeFile}
                    toast={setToast}
                  />
                )}
                {step.id === 'bank' && (
                  <BankStep
                    draft={drafts.bank}
                    errors={errors}
                    country={view.merchant.country}
                    onChange={(d) => update('bank', d)}
                    toast={setToast}
                  />
                )}
                {step.id === 'plan' && (
                  <PlanStep
                    draft={drafts.plan}
                    plans={view.plans}
                    errors={errors}
                    onChange={(d) => update('plan', d)}
                  />
                )}
                {step.id === 'website' && (
                  <WebsiteStep
                    initialUrl={drafts.business.website ?? ''}
                    result={view.website}
                    run={runWebsiteCheck}
                  />
                )}
                {step.id === 'payments' && (
                  <PaymentsStep
                    draft={drafts.payments}
                    errors={errors}
                    country={view.merchant.country}
                    onChange={(d) => update('payments', d)}
                  />
                )}
                {step.id === 'review' && (
                  <ReviewStep
                    drafts={drafts}
                    view={view}
                    declared={declared}
                    onDeclare={setDeclared}
                    goTo={goTo}
                  />
                )}
              </div>
            </div>
          </main>
          <ActionBar
            index={current}
            total={TOTAL}
            status={autosave.status}
            busy={busy}
            onBack={() => goTo(Math.max(0, current - 1))}
            onNext={next}
          />
        </div>
      </div>
      {submitted && (
        <SuccessOverlay
          reference={view.reference}
          email={email}
          onDone={() => router.replace('/')}
        />
      )}
      <Toast message={toast} />
    </div>
  );
}

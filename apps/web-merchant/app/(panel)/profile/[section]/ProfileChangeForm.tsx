'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { MerchantProfile, ProfileSection } from '@payvo/schemas';
import { Button, Card, Toast, useToast } from '@payvo/ui';
import { api, fieldErrors } from '@payvo/ui/auth';
import type { BankDraft, BusinessDraft, DirectorDraft, Errors } from '@/components/onboarding/model';
import { BankStep } from '@/components/onboarding/steps/BankStep';
import { BusinessStep } from '@/components/onboarding/steps/BusinessStep';
import { DirectorsStep } from '@/components/onboarding/steps/DirectorsStep';

/** Issues come back as `data.<path>`; the step forms key errors by `<path>`. */
const stepErrors = (errors: Errors): Errors =>
  Object.fromEntries(Object.entries(errors).map(([k, v]) => [k.replace(/^data\./, ''), v]));

export function ProfileChangeForm({ section, profile }: { section: ProfileSection; profile: MerchantProfile }) {
  const router = useRouter();
  const [business, setBusiness] = useState<BusinessDraft>(profile.business);
  const [directors, setDirectors] = useState<{ directors: DirectorDraft[] }>({ directors: profile.directors });
  const [bank, setBank] = useState<{ accounts: BankDraft[] }>({ accounts: profile.accounts });
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [toast, showToast] = useToast();

  const data = { business, directors, bank }[section];
  const initial = { business: profile.business, directors: { directors: profile.directors }, bank: { accounts: profile.accounts } }[section];

  async function send() {
    if (JSON.stringify(data) === JSON.stringify(initial)) return showToast('Nothing has changed yet');
    setBusy(true);
    const res = await api('POST', '/merchant/profile/changes', { section, data });
    if (res.ok) {
      router.push('/profile');
      router.refresh();
      return;
    }
    setBusy(false);
    setErrors(stepErrors(fieldErrors(res.error)));
    showToast(res.error.issues?.length ? 'Check the highlighted fields' : res.error.message);
  }

  return (
    <div className="onb onb-embed">
      <Card>
        <div className="card-body">
          {section === 'business' && <BusinessStep draft={business} errors={errors} onChange={setBusiness} reviewedOnly />}
          {section === 'directors' && <DirectorsStep draft={directors} errors={errors} onChange={setDirectors} toast={showToast} />}
          {section === 'bank' && <BankStep draft={bank} errors={errors} country={profile.merchant.country} onChange={setBank} toast={showToast} />}
        </div>
      </Card>
      <div className="form-end">
        <Link href="/profile" className="btn btn-default">
          Cancel
        </Link>
        <Button loading={busy} onClick={send}>
          Send for review
        </Button>
      </div>
      <Toast message={toast} />
    </div>
  );
}

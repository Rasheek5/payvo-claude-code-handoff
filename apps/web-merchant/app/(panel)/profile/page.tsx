import type { Metadata } from 'next';
import Link from 'next/link';
import { PROFILE_SECTION_LABELS, type MerchantProfile, type ProfileSection } from '@payvo/schemas';
import { Card, PageHeader } from '@payvo/ui';
import { AccountsTable, BusinessFacts, DirectorsTable } from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
import { canEdit, canView, panelGet, requirePanelSession } from '@/lib/session';
import { ChangesCard } from './ChangesCard';
import { ContactCard } from './ContactCard';
import { LogoCard } from './LogoCard';

export const metadata: Metadata = { title: 'Business Profile' };

/**
 * Business Profile (owner decision: edits split by risk). Contact details save at once; business
 * details, directors and settlement accounts change through a request Payvo reviews.
 */
export default async function ProfilePage() {
  const me = await requirePanelSession();
  if (!canView(me, 'profile')) return <NoAccess module="profile" />;
  const profile = await panelGet<MerchantProfile>('/merchant/profile');
  const editable = canEdit(me, 'profile');
  const waiting = new Set(profile.changes.filter((c) => c.status === 'pending').map((c) => c.section));

  const requestChange = (section: ProfileSection) =>
    editable &&
    (waiting.has(section) ? (
      <span className="badge b-amber">Change waiting for review</span>
    ) : (
      <Link href={`/profile/${section}`} className="btn btn-default btn-sm">
        Request change
      </Link>
    ));

  return (
    <>
      <PageHeader title="Business Profile" subtitle={`${profile.merchant.legalName}: the details Payvo holds for your business.`} />
      {profile.changes.length > 0 && <ChangesCard changes={profile.changes} editable={editable} />}
      <ContactCard business={profile.business} editable={editable} />
      <LogoCard logoUrl={profile.merchant.logoUrl} name={profile.merchant.legalName} editable={editable} />
      <Card title={PROFILE_SECTION_LABELS.business} subtitle="Verified by Payvo. Changes apply once Payvo approves them." actions={requestChange('business')}>
        <div className="card-body">
          <BusinessFacts business={profile.business} />
        </div>
      </Card>
      <Card title={PROFILE_SECTION_LABELS.directors} actions={requestChange('directors')}>
        <DirectorsTable directors={profile.directors} />
      </Card>
      <Card title={PROFILE_SECTION_LABELS.bank} subtitle="Payouts go to the primary account." actions={requestChange('bank')}>
        <AccountsTable accounts={profile.accounts} />
      </Card>
    </>
  );
}

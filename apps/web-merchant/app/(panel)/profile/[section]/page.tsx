import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { PROFILE_SECTIONS, PROFILE_SECTION_LABELS, type MerchantProfile, type ProfileSection } from '@payvo/schemas';
import { PageHeader } from '@payvo/ui';
import { NoAccess } from '@/components/States';
import { canEdit, panelGet, requirePanelSession } from '@/lib/session';
import { ProfileChangeForm } from './ProfileChangeForm';
// The onboarding step forms are reused as they are; their classes don't clash with the panel's.
import '../../../onboarding/onboarding.css';

export const metadata: Metadata = { title: 'Request a profile change' };

const isSection = (s: string): s is ProfileSection => (PROFILE_SECTIONS as readonly string[]).includes(s);

/** Business Profile → Request change: the onboarding form for one section, sent to Payvo for review. */
export default async function ProfileChangePage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (!isSection(section)) notFound();
  const me = await requirePanelSession();
  if (!canEdit(me, 'profile')) return <NoAccess module="profile" />;
  const profile = await panelGet<MerchantProfile>('/merchant/profile');
  if (profile.changes.some((c) => c.section === section && c.status === 'pending')) redirect('/profile');

  return (
    <>
      <PageHeader
        title={`Change ${PROFILE_SECTION_LABELS[section].toLowerCase()}`}
        subtitle="Payvo reviews this change before it applies. Until then, your current details stay in use."
        actions={
          <Link href="/profile" className="btn btn-default btn-sm">
            ← Business Profile
          </Link>
        }
      />
      <ProfileChangeForm section={section} profile={profile} />
    </>
  );
}

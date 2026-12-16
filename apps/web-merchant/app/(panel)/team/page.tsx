import type { Metadata } from 'next';
import type { MerchantRoleView, MerchantTeamMember } from '@payvo/schemas';
import { NoAccess } from '@/components/States';
import { canEdit, canView, panelGet, requirePanelSession } from '@/lib/session';
import { MerchantTeam } from './MerchantTeam';
import { RolesCard } from './RolesCard';

export const metadata: Metadata = { title: 'Team & Roles' };

/** The merchant's people and its own roles. Only Owners grant or change the Owner role. */
export default async function TeamPage() {
  const me = await requirePanelSession();
  if (!canView(me, 'team')) return <NoAccess module="team" />;
  const [members, roles] = await Promise.all([
    panelGet<MerchantTeamMember[]>('/merchant/team'),
    panelGet<MerchantRoleView[]>('/merchant/roles'),
  ]);
  const editable = canEdit(me, 'team');
  return (
    <>
      <MerchantTeam members={members} roles={roles} meId={me.user.id} isOwner={me.role.isOwner} editable={editable} />
      <RolesCard roles={roles} editable={editable} />
    </>
  );
}

import type { Metadata } from 'next';
import type { TeamMember } from '@payvo/schemas';
import { NoAccess } from '@/components/States';
import { serverGet } from '@/lib/server-api';
import { canEdit, canView, requireSession } from '@/lib/session';
import { RolesMatrix } from './RolesMatrix';
import { AdminTeamView } from './AdminTeamView';

export const metadata: Metadata = { title: 'Team & Roles' };

export default async function TeamPage() {
  const me = await requireSession();
  if (!canView(me, 'team')) return <NoAccess module="team" />;
  const members = await serverGet<TeamMember[]>('/admin/team');

  return (
    <>
      <AdminTeamView members={members} meId={me.user.id} editable={canEdit(me, 'team')} />
      <RolesMatrix />
    </>
  );
}

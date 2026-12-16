'use client';
import { ADMIN_ROLE_LABELS, adminRoleSchema, type AdminRole, type TeamMember } from '@payvo/schemas';
import { TeamMembersView } from '@payvo/ui/views';
import { RoleBadge } from '@/components/RoleBadge';

const ROLES = adminRoleSchema.options.map((r) => ({ value: r, label: ADMIN_ROLE_LABELS[r] }));

/** Staff Team & Roles: the shared team view with Payvo's fixed admin roles. */
export function AdminTeamView({ members, meId, editable }: { members: TeamMember[]; meId: string; editable: boolean }) {
  return (
    <TeamMembersView
      audience="admin"
      members={members}
      meId={meId}
      editable={editable}
      roles={ROLES}
      defaultRole="SUPPORT"
      renderRole={(r) => <RoleBadge role={r as AdminRole} />}
    />
  );
}

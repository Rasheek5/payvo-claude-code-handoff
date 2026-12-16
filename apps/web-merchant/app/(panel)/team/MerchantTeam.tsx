'use client';
import type { MerchantRoleView, MerchantTeamMember } from '@payvo/schemas';
import { TeamMembersView } from '@payvo/ui/views';

/**
 * The shared team view with the merchant's own roles. Non-Owners don't see the Owner role in the
 * pickers and can't act on Owners (the API refuses it too).
 */
export function MerchantTeam({
  members,
  roles,
  meId,
  isOwner,
  editable,
}: {
  members: MerchantTeamMember[];
  roles: MerchantRoleView[];
  meId: string;
  isOwner: boolean;
  editable: boolean;
}) {
  const ownerRoles = new Set(roles.filter((r) => r.isOwner).map((r) => r.id));
  const options = roles.map((r) => ({ value: r.id, label: r.name }));
  return (
    <TeamMembersView
      audience="merchant"
      members={members}
      meId={meId}
      editable={editable}
      roles={options}
      assignable={isOwner ? options : options.filter((o) => !ownerRoles.has(o.value))}
      defaultRole={roles.find((r) => r.name === 'Viewer')?.id ?? ''}
      renderRole={(id) => (
        <span className={ownerRoles.has(id) ? 'badge b-violet' : 'mpill mpill-gray'}>
          {roles.find((r) => r.id === id)?.name ?? 'Unknown role'}
        </span>
      )}
      canManage={(m) => isOwner || !ownerRoles.has(m.role)}
    />
  );
}

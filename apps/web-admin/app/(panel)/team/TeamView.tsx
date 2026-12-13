'use client';
import { useMemo, useState } from 'react';
import {
  ADMIN_ROLE_LABELS,
  adminRoleSchema,
  type AdminRole,
  type AdminStatus,
  type TeamMember,
} from '@payvo/schemas';
import {
  Button,
  Card,
  ConfirmDialog,
  FilterPills,
  PageHeader,
  Toast,
  formatDate,
  formatRelative,
  useToast,
} from '@payvo/ui';
import { RoleBadge } from '@/components/RoleBadge';
import { useApiAction } from '@/lib/use-api-action';
import { EditMemberModal } from './EditMemberModal';
import { InviteModal } from './InviteModal';

type Dialog =
  | { kind: 'invite' }
  | { kind: 'edit'; member: TeamMember }
  | { kind: 'revoke'; member: TeamMember }
  | null;

const STATUS_OPTIONS = [
  { value: null, label: 'All' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INVITED', label: 'Invited' },
  { value: 'SUSPENDED', label: 'Suspended' },
] as const;

const ROLE_OPTIONS = [
  { value: null, label: 'All roles' },
  ...adminRoleSchema.options.map((r) => ({ value: r, label: ADMIN_ROLE_LABELS[r] })),
];

/** Team & Roles page body: header action, members table and its dialogs. */
export function TeamView({
  members,
  meId,
  editable,
}: {
  members: TeamMember[];
  meId: string;
  editable: boolean;
}) {
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [role, setRole] = useState<AdminRole | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [toast, showToast] = useToast();
  const [resending, setResending] = useState<string | null>(null);
  const run = useApiAction();

  // The staff list is small, so filtering client-side keeps the pills instant.
  const visible = useMemo(
    () => members.filter((m) => (!status || m.status === status) && (!role || m.role === role)),
    [members, status, role],
  );

  async function resend(m: TeamMember) {
    setResending(m.id);
    const res = await run('POST', `/admin/team/${m.id}/invite/resend`);
    setResending(null);
    showToast(res.ok ? `Invite re-sent to ${m.email}` : res.error.message);
  }

  return (
    <>
      <PageHeader
        title="Team & Roles"
        subtitle="Manage admin users and access permissions."
        actions={
          editable && <Button onClick={() => setDialog({ kind: 'invite' })}>+ Invite Admin</Button>
        }
      />
      <Card
        title="Admin users"
        subtitle={`${members.length} ${members.length === 1 ? 'member' : 'members'}`}
      >
        <div className="filters card-filters">
          <FilterPills
            label="Filter by status"
            options={[...STATUS_OPTIONS]}
            value={status}
            onChange={setStatus}
          />
          <span className="filters-sep" aria-hidden />
          <FilterPills
            label="Filter by role"
            options={ROLE_OPTIONS}
            value={role}
            onChange={setRole}
          />
        </div>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Member</th>
                <th>Role</th>
                <th>Status</th>
                <th>Last sign-in</th>
                <th>Added</th>
                {editable && <th aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {visible.map((m) => (
                <tr key={m.id}>
                  <td>
                    <div className="td-bold">
                      {m.fullName ?? '—'}
                      {m.id === meId && <span className="mpill mpill-gray you-tag">You</span>}
                    </div>
                    <div className="td-sub">{m.email}</div>
                  </td>
                  <td>
                    <RoleBadge role={m.role} />
                  </td>
                  <td>
                    <StatusBadge member={m} />
                  </td>
                  <td className="td-mono">
                    {m.lastLoginAt ? formatRelative(m.lastLoginAt) : 'Never'}
                  </td>
                  <td className="td-mono">{formatDate(m.createdAt)}</td>
                  {editable && (
                    <td className="td-actions">
                      {m.id !== meId && m.status === 'INVITED' && (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={resending === m.id}
                            onClick={() => void resend(m)}
                          >
                            Resend
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setDialog({ kind: 'edit', member: m })}
                          >
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="danger-soft"
                            onClick={() => setDialog({ kind: 'revoke', member: m })}
                          >
                            Revoke
                          </Button>
                        </>
                      )}
                      {m.id !== meId && m.status !== 'INVITED' && (
                        <Button
                          size="sm"
                          variant="default"
                          onClick={() => setDialog({ kind: 'edit', member: m })}
                        >
                          Edit
                        </Button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={editable ? 6 : 5} className="tbl-empty">
                    No members match these filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {dialog?.kind === 'invite' && (
        <InviteModal
          onClose={() => setDialog(null)}
          onInvited={(email) => showToast(`Invite sent to ${email}`)}
        />
      )}
      {dialog?.kind === 'edit' && (
        <EditMemberModal
          member={dialog.member}
          onClose={() => setDialog(null)}
          onSaved={() => showToast('Member updated')}
        />
      )}
      {dialog?.kind === 'revoke' && (
        <ConfirmDialog
          title="Revoke invite?"
          confirmLabel="Revoke invite"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            const res = await run('DELETE', `/admin/team/${dialog.member.id}/invite`);
            if (!res.ok) return res.error.message;
            showToast('Invite revoked');
          }}
        >
          The invite link sent to <strong>{dialog.member.email}</strong> will stop working, and they
          will be removed from the team. You can invite them again later.
        </ConfirmDialog>
      )}
      <Toast message={toast} />
    </>
  );
}

function StatusBadge({ member }: { member: TeamMember }) {
  switch (member.status) {
    case 'ACTIVE':
      return <span className="badge b-green">Active</span>;
    case 'SUSPENDED':
      return <span className="badge b-red">Suspended</span>;
    case 'INVITED': {
      const expired = !member.inviteExpiresAt || new Date(member.inviteExpiresAt) <= new Date();
      return (
        <span
          className={`badge ${expired ? 'b-gray' : 'b-amber'}`}
          title={
            member.inviteExpiresAt
              ? `Link expires ${formatDate(member.inviteExpiresAt)}`
              : undefined
          }
        >
          {expired ? 'Invite expired' : 'Invited'}
        </span>
      );
    }
  }
}

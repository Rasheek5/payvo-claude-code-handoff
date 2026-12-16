'use client';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { SETUP_TOKEN_TTL_SECONDS, type AdminStatus, type PanelMember } from '@payvo/schemas';
import { fieldErrors } from '../auth/api';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { SelectField, TextField } from '../components/Field';
import { FilterPills } from '../components/FilterPills';
import { formatDate, formatRelative } from '../components/format';
import { useToast } from '../components/hooks';
import { Modal, ModalBody } from '../components/Modal';
import { Card, PageHeader } from '../components/Page';
import { Toast } from '../components/Toast';
import { apiPath, type Audience } from './audience';
import { useApiAction } from './use-api-action';

export interface RoleOption {
  value: string;
  label: string;
}

type Dialog =
  | { kind: 'invite' }
  | { kind: 'edit'; member: PanelMember }
  | { kind: 'revoke'; member: PanelMember }
  | null;

const STATUS_OPTIONS = [
  { value: null, label: 'All' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INVITED', label: 'Invited' },
  { value: 'SUSPENDED', label: 'Suspended' },
] as const;

const COPY = {
  admin: {
    subtitle: 'Manage admin users and access permissions.',
    card: 'Admin users',
    invite: 'Invite Admin',
    inviteTitle: 'Invite admin',
    inviteHours: SETUP_TOKEN_TTL_SECONDS.admin / 3600,
  },
  merchant: {
    subtitle: 'Invite your team and choose what each role can see and do.',
    card: 'Team members',
    invite: 'Invite Teammate',
    inviteTitle: 'Invite teammate',
    inviteHours: SETUP_TOKEN_TTL_SECONDS.member / 3600,
  },
} as const;

/**
 * Team & Roles page body in both panels: header action, members table and its dialogs (invite,
 * edit role or access, resend and revoke invites). `roles` labels each member's role;
 * `assignable` are the roles this user may hand out; `canManage` hides actions on members they
 * may not change (merchant Owners, for non-Owners). The API enforces the same rules.
 */
export function TeamMembersView({
  audience,
  members,
  meId,
  editable,
  roles,
  assignable = roles,
  defaultRole,
  renderRole,
  canManage = () => true,
}: {
  audience: Audience;
  members: PanelMember[];
  meId: string;
  editable: boolean;
  roles: RoleOption[];
  assignable?: RoleOption[];
  defaultRole: string;
  renderRole?: (role: string) => ReactNode;
  canManage?: (m: PanelMember) => boolean;
}) {
  const copy = COPY[audience];
  const endpoint = apiPath(audience, '/team');
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [toast, showToast] = useToast();
  const [resending, setResending] = useState<string | null>(null);
  const run = useApiAction();
  const manageable = (m: PanelMember) => m.id !== meId && canManage(m);
  const labelOf = (r: string) => roles.find((o) => o.value === r)?.label ?? 'Unknown role';
  const showRole = renderRole ?? ((r: string) => <span className="mpill mpill-gray">{labelOf(r)}</span>);

  // Teams are small, so filtering client-side keeps the pills instant.
  const visible = useMemo(
    () => members.filter((m) => (!status || m.status === status) && (!role || m.role === role)),
    [members, status, role],
  );

  async function resend(m: PanelMember) {
    setResending(m.id);
    const res = await run('POST', `${endpoint}/${m.id}/invite/resend`);
    setResending(null);
    showToast(res.ok ? `Invite re-sent to ${m.email}` : res.error.message);
  }

  return (
    <>
      <PageHeader
        title="Team & Roles"
        subtitle={copy.subtitle}
        actions={
          editable && <Button onClick={() => setDialog({ kind: 'invite' })}>+ {copy.invite}</Button>
        }
      />
      <Card
        title={copy.card}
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
            options={[{ value: null, label: 'All roles' }, ...roles]}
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
                    {showRole(m.role)}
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
                      {manageable(m) && m.status === 'INVITED' && (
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
                      {manageable(m) && m.status !== 'INVITED' && (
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
          endpoint={endpoint}
          title={copy.inviteTitle}
          hours={copy.inviteHours}
          roles={assignable}
          defaultRole={defaultRole}
          onClose={() => setDialog(null)}
          onInvited={(email) => showToast(`Invite sent to ${email}`)}
        />
      )}
      {dialog?.kind === 'edit' && (
        <EditMemberModal
          endpoint={endpoint}
          member={dialog.member}
          roles={assignable}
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
            const res = await run('DELETE', `${endpoint}/${dialog.member.id}/invite`);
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

function StatusBadge({ member }: { member: PanelMember }) {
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

function InviteModal({
  endpoint,
  title,
  hours,
  roles,
  defaultRole,
  onClose,
  onInvited,
}: {
  endpoint: string;
  title: string;
  hours: number;
  roles: RoleOption[];
  defaultRole: string;
  onClose: () => void;
  onInvited: (email: string) => void;
}) {
  const run = useApiAction();
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState(roles.some((r) => r.value === defaultRole) ? defaultRole : (roles[0]?.value ?? ''));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    const res = await run<PanelMember>('POST', `${endpoint}/invites`, {
      email,
      role,
      fullName: fullName.trim() || undefined,
    });
    setBusy(false);
    if (res.ok) {
      onInvited(res.data.email);
      onClose();
    } else if (res.error.code === 'VALIDATION_FAILED') {
      setErrors(fieldErrors(res.error));
    } else if (res.error.code === 'EMAIL_TAKEN') {
      setErrors({ email: res.error.message });
    } else {
      setFormError(res.error.message);
    }
  }

  return (
    <Modal
      title={title}
      subtitle={`They'll get an email link to set a password. It expires in ${hours} hours.`}
      onClose={onClose}
      dismissible={!busy}
    >
      <form onSubmit={(e) => void submit(e)} noValidate>
        <ModalBody>
          <TextField
            label="Work email"
            type="email"
            autoComplete="off"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={errors.email}
          />
          <TextField
            label="Full name"
            hint="Optional. They can change it when they accept."
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            error={errors.fullName}
          />
          <SelectField
            label="Role"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            error={errors.role}
          >
            {roles.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </SelectField>
          {formError && <Alert tone="err">{formError}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Send invite
          </Button>
        </div>
      </form>
    </Modal>
  );
}

type EditableStatus = 'ACTIVE' | 'SUSPENDED';

function EditMemberModal({
  endpoint,
  member,
  roles,
  onClose,
  onSaved,
}: {
  endpoint: string;
  member: PanelMember;
  roles: RoleOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const run = useApiAction();
  const canChangeStatus = member.status !== 'INVITED';
  const [role, setRole] = useState(member.role);
  const [status, setStatus] = useState<EditableStatus>(
    member.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const change: { role?: string; status?: EditableStatus } = {
    ...(role !== member.role ? { role } : {}),
    ...(canChangeStatus && status !== member.status ? { status } : {}),
  };
  const dirty = Object.keys(change).length > 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!dirty) return;
    setBusy(true);
    setError(null);
    const res = await run('PATCH', `${endpoint}/${member.id}`, change);
    setBusy(false);
    if (!res.ok) return setError(res.error.message);
    onSaved();
    onClose();
  }

  return (
    <Modal
      title="Edit member"
      subtitle={member.fullName ? `${member.fullName} · ${member.email}` : member.email}
      onClose={onClose}
      dismissible={!busy}
    >
      <form onSubmit={(e) => void submit(e)}>
        <ModalBody>
          <SelectField
            label="Role"
            value={role}
            onChange={(e) => setRole(e.target.value)}
          >
            {roles.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </SelectField>
          {canChangeStatus && (
            <fieldset className="field fieldset">
              <legend className="legend">Access</legend>
              <div className="choice-row two">
                {(['ACTIVE', 'SUSPENDED'] as const).map((s) => (
                  <label key={s} className="choice">
                    <input
                      type="radio"
                      name="status"
                      value={s}
                      checked={status === s}
                      onChange={() => setStatus(s)}
                    />
                    {s === 'ACTIVE' ? 'Active' : 'Suspended'}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {status === 'SUSPENDED' && member.status !== 'SUSPENDED' && (
            <div className="modal-note">
              Suspending signs <strong>{member.email}</strong> out everywhere immediately. They
              can't sign in until reactivated.
            </div>
          )}
          {error && <Alert tone="err">{error}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} disabled={!dirty}>
            Save changes
          </Button>
        </div>
      </form>
    </Modal>
  );
}

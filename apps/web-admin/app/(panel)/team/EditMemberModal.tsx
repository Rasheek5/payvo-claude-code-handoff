'use client';
import { useState, type FormEvent } from 'react';
import {
  ADMIN_ROLE_LABELS,
  adminRoleSchema,
  type AdminRole,
  type TeamMember,
  type TeamMemberUpdate,
} from '@payvo/schemas';
import { Alert, Button, Modal, ModalBody, SelectField } from '@payvo/ui';
import { useApiAction } from '@/lib/use-api-action';

type EditableStatus = 'ACTIVE' | 'SUSPENDED';

export function EditMemberModal({
  member,
  onClose,
  onSaved,
}: {
  member: TeamMember;
  onClose: () => void;
  onSaved: () => void;
}) {
  const run = useApiAction();
  const canChangeStatus = member.status !== 'INVITED';
  const [role, setRole] = useState<AdminRole>(member.role);
  const [status, setStatus] = useState<EditableStatus>(
    member.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const change: TeamMemberUpdate = {
    ...(role !== member.role ? { role } : {}),
    ...(canChangeStatus && status !== member.status ? { status } : {}),
  };
  const dirty = Object.keys(change).length > 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!dirty) return;
    setBusy(true);
    setError(null);
    const res = await run('PATCH', `/admin/team/${member.id}`, change);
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
            onChange={(e) => setRole(e.target.value as AdminRole)}
          >
            {adminRoleSchema.options.map((r) => (
              <option key={r} value={r}>
                {ADMIN_ROLE_LABELS[r]}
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

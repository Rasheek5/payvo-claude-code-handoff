'use client';
import { useState, type FormEvent } from 'react';
import {
  ADMIN_ROLE_LABELS,
  adminRoleSchema,
  type AdminRole,
  type TeamMember,
} from '@payvo/schemas';
import { Alert, Button, Modal, ModalBody, SelectField, TextField } from '@payvo/ui';
import { fieldErrors } from '@payvo/ui/auth';
import { useApiAction } from '@/lib/use-api-action';

export function InviteModal({
  onClose,
  onInvited,
}: {
  onClose: () => void;
  onInvited: (email: string) => void;
}) {
  const run = useApiAction();
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<AdminRole>('SUPPORT');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    const res = await run<TeamMember>('POST', '/admin/team/invites', {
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
      title="Invite admin"
      subtitle="They'll get an email link to set a password. It expires in 48 hours."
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
            onChange={(e) => setRole(e.target.value as AdminRole)}
            error={errors.role}
          >
            {adminRoleSchema.options.map((r) => (
              <option key={r} value={r}>
                {ADMIN_ROLE_LABELS[r]}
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

'use client';
import { useState, type FormEvent } from 'react';
import {
  MERCHANT_MODULES,
  MERCHANT_MODULE_LABELS,
  type Access,
  type MerchantPermissions,
  type MerchantRoleView,
} from '@payvo/schemas';
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  Modal,
  ModalBody,
  TextField,
  Toast,
  useToast,
} from '@payvo/ui';
import { fieldErrors } from '@payvo/ui/auth';
import { useApiAction } from '@payvo/ui/views';
import { NAV } from '@/lib/nav';

type Dialog = { kind: 'edit'; role: MerchantRoleView | null } | { kind: 'delete'; role: MerchantRoleView } | null;

const ACCESS: { value: Access; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'view', label: 'View' },
  { value: 'edit', label: 'Edit' },
];

const NO_ACCESS = Object.fromEntries(MERCHANT_MODULES.map((m) => [m, 'none'])) as MerchantPermissions;

function summary(p: MerchantPermissions): string {
  const count = (a: Access) => MERCHANT_MODULES.filter((m) => p[m] === a).length;
  const [edit, view] = [count('edit'), count('view')];
  if (edit === MERCHANT_MODULES.length) return 'Full access';
  return [edit && `Edit ${edit}`, view && `View ${view}`].filter(Boolean).join(' · ') || 'No access';
}

/** The merchant's roles: the locked Owner plus its own, each with an access level per section. */
export function RolesCard({ roles, editable }: { roles: MerchantRoleView[]; editable: boolean }) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const [toast, showToast] = useToast();
  const run = useApiAction();

  return (
    <>
      <Card
        title="Roles & permissions"
        subtitle="Each role sets what its members can see (View) and change (Edit) in every section. Changes apply immediately."
        actions={
          editable && (
            <Button size="sm" variant="default" onClick={() => setDialog({ kind: 'edit', role: null })}>
              + New Role
            </Button>
          )
        }
      >
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Role</th>
                <th>Access</th>
                <th>Members</th>
                {editable && <th aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {roles.map((r) => (
                <tr key={r.id}>
                  <td>
                    <div className="td-bold">{r.name}</div>
                    {r.description && <div className="td-sub">{r.description}</div>}
                  </td>
                  <td className="td-sub">{summary(r.permissions)}</td>
                  <td className="td-mono">{r.memberCount}</td>
                  {editable && (
                    <td className="td-actions">
                      {r.isOwner ? (
                        <span className="mpill mpill-gray">Locked</span>
                      ) : (
                        <>
                          <Button size="sm" variant="default" onClick={() => setDialog({ kind: 'edit', role: r })}>
                            Edit
                          </Button>
                          <Button size="sm" variant="danger-soft" onClick={() => setDialog({ kind: 'delete', role: r })}>
                            Delete
                          </Button>
                        </>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {dialog?.kind === 'edit' && (
        <RoleModal
          role={dialog.role}
          onClose={() => setDialog(null)}
          onSaved={(name) => showToast(dialog.role ? `${name} updated` : `${name} created`)}
        />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmDialog
          title="Delete role?"
          confirmLabel="Delete role"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            const res = await run('DELETE', `/merchant/roles/${dialog.role.id}`);
            if (!res.ok) return res.error.message;
            showToast('Role deleted');
          }}
        >
          <strong>{dialog.role.name}</strong> will be removed. Roles that people still have can&apos;t be deleted:
          move them to another role first.
        </ConfirmDialog>
      )}
      <Toast message={toast} />
    </>
  );
}

function RoleModal({
  role,
  onClose,
  onSaved,
}: {
  role: MerchantRoleView | null;
  onClose: () => void;
  onSaved: (name: string) => void;
}) {
  const run = useApiAction();
  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [permissions, setPermissions] = useState<MerchantPermissions>(role?.permissions ?? NO_ACCESS);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    const body = { name, description, permissions };
    const res = role
      ? await run<MerchantRoleView>('PATCH', `/merchant/roles/${role.id}`, body)
      : await run<MerchantRoleView>('POST', '/merchant/roles', body);
    setBusy(false);
    if (res.ok) {
      onSaved(res.data.name);
      return onClose();
    }
    if (res.error.code === 'VALIDATION_FAILED' || res.error.code === 'NAME_TAKEN') setErrors(fieldErrors(res.error));
    else setFormError(res.error.message);
  }

  return (
    <Modal title={role ? `Edit ${role.name}` : 'New role'} onClose={onClose} dismissible={!busy} wide>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <ModalBody>
          <TextField label="Name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} error={errors.name} />
          <TextField
            label="Description (optional)"
            maxLength={200}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            error={errors.description}
          />
          <div className="tbl-wrap">
            <table className="tbl" aria-label="Permissions">
              <thead>
                <tr>
                  <th>Section</th>
                  <th>Access</th>
                </tr>
              </thead>
              {NAV.map((g) => (
                <tbody key={g.label}>
                  <tr className="perm-group">
                    <td colSpan={2}>{g.label}</td>
                  </tr>
                  {g.items.map(({ module }) => (
                    <tr key={module}>
                      <td className="td-bold">{MERCHANT_MODULE_LABELS[module]}</td>
                      <td>
                        <div className="seg" role="radiogroup" aria-label={`${MERCHANT_MODULE_LABELS[module]} access`}>
                          {ACCESS.map((a) => (
                            <button
                              key={a.value}
                              type="button"
                              role="radio"
                              aria-checked={permissions[module] === a.value}
                              className={permissions[module] === a.value ? 'on' : undefined}
                              onClick={() => setPermissions((p) => ({ ...p, [module]: a.value }))}
                            >
                              {a.label}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
          {formError && <Alert tone="err">{formError}</Alert>}
        </ModalBody>
        <div className="modal-foot">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {role ? 'Save role' : 'Create role'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

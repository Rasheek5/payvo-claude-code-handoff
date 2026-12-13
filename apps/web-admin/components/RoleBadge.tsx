import { ADMIN_ROLE_LABELS, type AdminRole } from '@payvo/schemas';

const ROLE_CLASS: Record<AdminRole, string> = {
  SUPER_ADMIN: 'r-super',
  OPERATIONS: 'r-ops',
  FINANCE: 'r-fin',
  COMPLIANCE: 'r-comp',
  SUPPORT: 'r-sup',
};

export function RoleBadge({ role }: { role: AdminRole }) {
  return <span className={`rbadge ${ROLE_CLASS[role]}`}>{ADMIN_ROLE_LABELS[role]}</span>;
}

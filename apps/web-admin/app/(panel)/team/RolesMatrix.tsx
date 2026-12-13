'use client';
import { useState } from 'react';
import {
  ADMIN_MODULE_LABELS,
  ADMIN_ROLE_LABELS,
  ROLE_PERMISSIONS,
  adminRoleSchema,
  type AdminRole,
} from '@payvo/schemas';
import { Card, FilterPills } from '@payvo/ui';
import { NAV } from '@/lib/nav';

/** Placeholder roles whose permissions are a draft until the owner confirms them (ADR-001). */
const PLACEHOLDER_ROLES: AdminRole[] = ['FINANCE', 'COMPLIANCE', 'SUPPORT'];

/** Read-only view of the role → module permission matrix enforced by the API. */
export function RolesMatrix() {
  const [role, setRole] = useState<AdminRole>('SUPER_ADMIN');
  const perms = ROLE_PERMISSIONS[role];

  return (
    <Card
      title="Roles & permissions"
      subtitle="Enforced on every API request. Changing the matrix is a code change."
    >
      <div className="filters card-filters">
        <FilterPills
          label="Show permissions for role"
          options={adminRoleSchema.options.map((r) => ({ value: r, label: ADMIN_ROLE_LABELS[r] }))}
          value={role}
          onChange={(r) => r && setRole(r)}
        />
      </div>
      {PLACEHOLDER_ROLES.includes(role) && (
        <p className="card-sub card-note">
          {ADMIN_ROLE_LABELS[role]} is a placeholder role: these permissions are a draft pending
          confirmation.
        </p>
      )}
      <div className="tbl-wrap">
        <table className="tbl" aria-label={`${ADMIN_ROLE_LABELS[role]} permissions`}>
          <thead>
            <tr>
              <th>Module</th>
              <th className="perm-cell">View</th>
              <th className="perm-cell">Edit</th>
            </tr>
          </thead>
          {NAV.map((g) => (
            <tbody key={g.label}>
              <tr className="perm-group">
                <td colSpan={3}>{g.label}</td>
              </tr>
              {g.items.map(({ module }) => (
                <tr key={module}>
                  <td className="td-bold">{ADMIN_MODULE_LABELS[module]}</td>
                  <td className="perm-cell">
                    <PermMark allowed={perms[module] !== 'none'} />
                  </td>
                  <td className="perm-cell">
                    <PermMark allowed={perms[module] === 'edit'} />
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </Card>
  );
}

function PermMark({ allowed }: { allowed: boolean }) {
  return allowed ? (
    <span className="perm-yes" role="img" aria-label="Allowed">
      ✓
    </span>
  ) : (
    <span className="perm-no" role="img" aria-label="Not allowed">
      —
    </span>
  );
}

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ADMIN_MODULE_LABELS, ADMIN_ROLE_LABELS, type MaintenanceStatus } from '@payvo/schemas';
import { Alert, initials } from '@payvo/ui';
import { PanelShell, type PanelNavGroup } from '@payvo/ui/panel';
import { NAV } from '@/lib/nav';
import { canView, type Me } from '@/lib/session';

/** The shared panel shell, with navigation filtered to what the admin's role can view. */
/** `maintenance`: while payments are paused, every page says so (Settings → Maintenance mode). */
export function AdminShell({ me, maintenance, children }: { me: Me; maintenance: MaintenanceStatus; children: ReactNode }) {
  const groups: PanelNavGroup[] = NAV.map((g) => ({
    label: g.label,
    items: g.items.filter((i) => canView(me, i.module)).map((i) => ({ key: i.module, label: ADMIN_MODULE_LABELS[i.module], href: i.href, icon: i.icon })),
  })).filter((g) => g.items.length > 0);
  const name = me.user.fullName ?? me.user.email;

  return (
    <PanelShell
      envLabel="Admin"
      base="Payvo"
      groups={groups}
      user={{ name, email: me.user.email, role: ADMIN_ROLE_LABELS[me.user.role], initials: initials(name) }}
      realm="admin"
    >
      {maintenance.enabled && (
        <div className="maint-banner">
          <Alert tone="warn">
            <strong>Maintenance mode is on:</strong> payment processing is paused for every merchant.{' '}
            {canView(me, 'settings') && <Link href="/settings">Settings</Link>}
          </Alert>
        </div>
      )}
      {children}
    </PanelShell>
  );
}

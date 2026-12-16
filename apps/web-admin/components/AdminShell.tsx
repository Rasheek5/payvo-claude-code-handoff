import type { ReactNode } from 'react';
import { ADMIN_MODULE_LABELS, ADMIN_ROLE_LABELS } from '@payvo/schemas';
import { initials } from '@payvo/ui';
import { PanelShell, type PanelNavGroup } from '@payvo/ui/panel';
import { NAV } from '@/lib/nav';
import { canView, type Me } from '@/lib/session';

/** The shared panel shell, with navigation filtered to what the admin's role can view. */
export function AdminShell({ me, children }: { me: Me; children: ReactNode }) {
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
      signOutPath="/auth/admin/logout"
    >
      {children}
    </PanelShell>
  );
}

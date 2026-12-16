import type { ReactNode } from 'react';
import { MERCHANT_MODULE_LABELS } from '@payvo/schemas';
import { initials } from '@payvo/ui';
import { PanelShell, type PanelNavGroup } from '@payvo/ui/panel';
import { NAV } from '@/lib/nav';
import { canView, type Me } from '@/lib/session';

/** The shared panel shell (same as admin), with navigation filtered to what the user's role can view. */
export function MerchantShell({ me, children }: { me: Me; children: ReactNode }) {
  const groups: PanelNavGroup[] = NAV.map((g) => ({
    label: g.label,
    items: g.items.filter((i) => canView(me, i.module)).map((i) => ({ key: i.module, label: MERCHANT_MODULE_LABELS[i.module], href: i.href, icon: i.icon })),
  })).filter((g) => g.items.length > 0);
  const name = me.user.fullName ?? me.user.email;

  return (
    <PanelShell envLabel="Merchant" base={me.merchant.legalName} groups={groups} user={{ name, email: me.user.email, role: me.role.name, initials: initials(name) }} signOutPath="/auth/merchant/logout">
      {children}
    </PanelShell>
  );
}

import type { ReactNode } from 'react';
import { ADMIN_ROLE_LABELS } from '@payvo/schemas';
import { initials } from '@payvo/ui';
import { NAV } from '@/lib/nav';
import { canView, type Me } from '@/lib/session';
import { SidebarNav, type VisibleGroup } from './SidebarNav';
import { Topbar } from './Topbar';
import { UserMenu } from './UserMenu';

/** Sidebar + top bar from payvo-admin-v3.html. Navigation is filtered to what the role can view. */
export function AdminShell({ me, children }: { me: Me; children: ReactNode }) {
  const groups: VisibleGroup[] = NAV.map((g) => ({
    label: g.label,
    items: g.items
      .filter((i) => canView(me, i.module))
      .map(({ module, href, icon }) => ({ module, href, icon })),
  })).filter((g) => g.items.length > 0);

  const name = me.user.fullName ?? me.user.email;
  const user = {
    name,
    email: me.user.email,
    role: ADMIN_ROLE_LABELS[me.user.role],
    initials: initials(name),
  };

  return (
    <div className="admin-shell">
      <aside className="sidebar" aria-label="Main navigation">
        <div className="sidebar-logo">
          <div className="logo-icon" aria-hidden>
            PV
          </div>
          <div className="logo-name">
            Pay<span>vo</span>
          </div>
          <div className="logo-env">Admin</div>
        </div>
        <SidebarNav groups={groups} />
        <div className="sidebar-footer">
          <div className="user-ava" aria-hidden>
            {user.initials}
          </div>
          <div className="user-meta">
            <div className="user-nm">{user.name}</div>
            <div className="user-rl">{user.role}</div>
          </div>
          <UserMenu user={user} placement="up" />
        </div>
      </aside>
      <div className="main">
        <Topbar user={user} />
        <main className="content">{children}</main>
      </div>
    </div>
  );
}

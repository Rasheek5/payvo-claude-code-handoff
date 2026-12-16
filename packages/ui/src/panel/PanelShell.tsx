import type { ReactNode } from 'react';
import type { PanelNavGroup, PanelUser } from './nav';
import { SidebarNav } from './SidebarNav';
import { Topbar } from './Topbar';
import { UserMenu } from './UserMenu';

/**
 * Sidebar + top bar from payvo-admin-v3.html, shared by the admin panel and the merchant app.
 * Callers pass only the nav items the user may view.
 */
export function PanelShell({
  envLabel,
  base,
  groups,
  user,
  signOutPath,
  children,
}: {
  /** Pill next to the logo: "Admin" or "Merchant". */
  envLabel: string;
  /** Breadcrumb root: "Payvo" or the merchant's name. */
  base: string;
  groups: PanelNavGroup[];
  user: PanelUser;
  signOutPath: string;
  children: ReactNode;
}) {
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
          <div className="logo-env">{envLabel}</div>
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
          <UserMenu user={user} signOutPath={signOutPath} placement="up" />
        </div>
      </aside>
      <div className="main">
        <Topbar groups={groups} base={base} user={user} signOutPath={signOutPath} />
        <main className="content">{children}</main>
      </div>
    </div>
  );
}

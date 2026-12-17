'use client';
import { usePathname } from 'next/navigation';
import type { Realm } from '@payvo/schemas';
import { activeNavItem, type PanelNavGroup, type PanelUser } from './nav';
import { UserMenu } from './UserMenu';

export function Topbar({ groups, base, user, realm }: { groups: PanelNavGroup[]; base: string; user: PanelUser; realm: Realm }) {
  const item = activeNavItem(groups, usePathname());
  return (
    <header className="topbar">
      <ol className="breadcrumb" aria-label="Breadcrumb">
        <li className="bc-base">{base}</li>
        <li className="bc-sep" aria-hidden>
          /
        </li>
        <li className="bc-cur" aria-current="page">
          {item?.label ?? 'Not found'}
        </li>
      </ol>
      <div className="topbar-right">
        {/* Global search and notifications are not built yet; shown per the prototype, inert. */}
        <div className="search-box" aria-disabled="true" title="Search is coming soon">
          <span aria-hidden>🔍</span> Search…<kbd>⌘K</kbd>
        </div>
        <button type="button" className="t-btn" disabled title="Notifications are coming soon" aria-label="Notifications (coming soon)">
          🔔
        </button>
        <UserMenu user={user} realm={realm} placement="down" avatarTrigger />
      </div>
    </header>
  );
}

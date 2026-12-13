'use client';
import { usePathname } from 'next/navigation';
import { ADMIN_MODULE_LABELS } from '@payvo/schemas';
import { navItemFor } from '@/lib/nav';
import { UserMenu, type ShellUser } from './UserMenu';

export function Topbar({ user }: { user: ShellUser }) {
  const item = navItemFor(usePathname());
  return (
    <header className="topbar">
      <ol className="breadcrumb" aria-label="Breadcrumb">
        <li className="bc-base">Payvo</li>
        <li className="bc-sep" aria-hidden>
          /
        </li>
        <li className="bc-cur" aria-current="page">
          {item ? ADMIN_MODULE_LABELS[item.module] : 'Not found'}
        </li>
      </ol>
      <div className="topbar-right">
        {/* Global search and notifications are not built yet; shown per the prototype, inert. */}
        <div className="search-box" aria-disabled="true" title="Search is coming soon">
          <span aria-hidden>🔍</span> Search…<kbd>⌘K</kbd>
        </div>
        <button
          type="button"
          className="t-btn"
          disabled
          title="Notifications are coming soon"
          aria-label="Notifications (coming soon)"
        >
          🔔
        </button>
        <UserMenu user={user} placement="down" avatarTrigger />
      </div>
    </header>
  );
}

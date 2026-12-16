'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { activeNavItem, type PanelNavGroup } from './nav';

export function SidebarNav({ groups }: { groups: PanelNavGroup[] }) {
  const active = activeNavItem(groups, usePathname())?.key;
  return (
    <nav className="sidebar-scroll">
      {groups.map((g) => (
        <ul key={g.label} className="nav-group" aria-label={g.label}>
          <li className="nav-group-label" aria-hidden>
            {g.label}
          </li>
          {g.items.map((i) => (
            <li key={i.key}>
              <Link href={i.href} className={`nav-item${active === i.key ? ' active' : ''}`} aria-current={active === i.key ? 'page' : undefined}>
                <span className="nav-icon" aria-hidden>
                  {i.icon}
                </span>
                {i.label}
              </Link>
            </li>
          ))}
        </ul>
      ))}
    </nav>
  );
}

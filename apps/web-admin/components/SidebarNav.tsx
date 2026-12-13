'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ADMIN_MODULE_LABELS, type AdminModule } from '@payvo/schemas';
import { navItemFor } from '@/lib/nav';

export interface VisibleGroup {
  label: string;
  items: { module: AdminModule; href: string; icon: string }[];
}

export function SidebarNav({ groups }: { groups: VisibleGroup[] }) {
  const active = navItemFor(usePathname())?.module;
  return (
    <nav className="sidebar-scroll">
      {groups.map((g) => (
        <ul key={g.label} className="nav-group" aria-label={g.label}>
          <li className="nav-group-label" aria-hidden>
            {g.label}
          </li>
          {g.items.map((i) => (
            <li key={i.module}>
              <Link
                href={i.href}
                className={`nav-item${active === i.module ? ' active' : ''}`}
                aria-current={active === i.module ? 'page' : undefined}
              >
                <span className="nav-icon" aria-hidden>
                  {i.icon}
                </span>
                {ADMIN_MODULE_LABELS[i.module]}
              </Link>
            </li>
          ))}
        </ul>
      ))}
    </nav>
  );
}

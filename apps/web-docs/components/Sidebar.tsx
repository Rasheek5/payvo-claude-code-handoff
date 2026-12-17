'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { NAV } from '@/lib/nav';

export function Sidebar() {
  const pathname = usePathname();
  return (
    <nav className="d-side" aria-label="Documentation">
      {NAV.map((group) => (
        <div key={group.label}>
          <h4>{group.label}</h4>
          {group.items.map((item) => (
            <Link key={item.href} href={item.href} aria-current={pathname === item.href ? 'page' : undefined}>
              {item.label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

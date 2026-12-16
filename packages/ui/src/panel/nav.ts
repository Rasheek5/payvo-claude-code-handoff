/** One sidebar link. `key` identifies the item (e.g. a permission module). */
export interface PanelNavItem {
  key: string;
  label: string;
  href: string;
  icon: string;
}

export interface PanelNavGroup {
  label: string;
  items: PanelNavItem[];
}

export interface PanelUser {
  name: string;
  email: string;
  /** Shown under the name, e.g. "Super Admin" or a merchant role. */
  role: string;
  initials: string;
}

/** The nav item a path belongs to: "/" only for the home item, else the longest matching prefix. */
export function activeNavItem(groups: PanelNavGroup[], pathname: string): PanelNavItem | undefined {
  const items = groups.flatMap((g) => g.items);
  if (pathname === '/') return items.find((i) => i.href === '/');
  return items
    .filter((i) => i.href !== '/' && (pathname === i.href || pathname.startsWith(`${i.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0];
}

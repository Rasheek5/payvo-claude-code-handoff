import type { AdminModule } from '@payvo/schemas';

export interface NavItem {
  module: AdminModule;
  href: string;
  icon: string;
  /** Build phase (docs/06) for screens not built yet; undefined = built. */
  comingInPhase?: number | 'later';
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/** Sidebar structure from payvo-admin-v3.html / docs/03. Items the user can't view are hidden. */
export const NAV: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { module: 'dashboard', href: '/', icon: '⊞', comingInPhase: 8 },
      { module: 'live', href: '/live', icon: '◉', comingInPhase: 8 },
      { module: 'analytics', href: '/analytics', icon: '↗', comingInPhase: 8 },
    ],
  },
  {
    label: 'Management',
    items: [
      { module: 'merchants', href: '/merchants', icon: '◫', comingInPhase: 6 },
      { module: 'confirmations', href: '/confirmations', icon: '✓', comingInPhase: 6 },
      { module: 'refunds', href: '/refunds', icon: '↩', comingInPhase: 8 },
      { module: 'settlements', href: '/settlements', icon: '⇄', comingInPhase: 8 },
      { module: 'mandates', href: '/mandates', icon: '▣', comingInPhase: 8 },
      { module: 'webhooks', href: '/webhooks', icon: '⚡', comingInPhase: 4 },
      { module: 'subscriptions', href: '/subscriptions', icon: '↻', comingInPhase: 7 },
    ],
  },
  {
    label: 'Infrastructure',
    items: [
      { module: 'vendors', href: '/vendors', icon: '⬡', comingInPhase: 3 },
      { module: 'mapper', href: '/mapper', icon: '⇌', comingInPhase: 3 },
      { module: 'methods', href: '/methods', icon: '◈', comingInPhase: 3 },
      { module: 'risk', href: '/risk', icon: '⚑', comingInPhase: 8 },
      { module: 'reports', href: '/reports', icon: '▤', comingInPhase: 8 },
      { module: 'sandbox', href: '/sandbox', icon: '⌘', comingInPhase: 9 },
    ],
  },
  {
    label: 'System',
    items: [
      { module: 'apiKeys', href: '/api-keys', icon: '⚿' },
      { module: 'team', href: '/team', icon: '◎' },
      { module: 'audit', href: '/audit-log', icon: '☰' },
      { module: 'settings', href: '/settings', icon: '⚙', comingInPhase: 'later' },
    ],
  },
];

export const NAV_ITEMS = NAV.flatMap((g) => g.items);

/** The nav item a path belongs to ("/team/x" -> team). */
export function navItemFor(pathname: string): NavItem | undefined {
  if (pathname === '/') return NAV_ITEMS.find((i) => i.href === '/');
  return NAV_ITEMS.find((i) => i.href !== '/' && (pathname === i.href || pathname.startsWith(`${i.href}/`)));
}

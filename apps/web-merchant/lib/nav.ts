import type { MerchantModule } from '@payvo/schemas';

export interface NavItem {
  module: MerchantModule;
  href: string;
  icon: string;
  /** Not built yet: the section shows "Coming soon". */
  soon?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/**
 * The merchant app mirrors the admin panel (owner decision 2026-12-16), scoped to one merchant.
 * Items the user's role can't view are hidden.
 */
export const NAV: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { module: 'dashboard', href: '/', icon: '⊞' },
      { module: 'live', href: '/live', icon: '◉' },
      { module: 'analytics', href: '/analytics', icon: '↗' },
    ],
  },
  {
    label: 'Management',
    items: [
      { module: 'confirmations', href: '/confirmations', icon: '✓', soon: true },
      { module: 'refunds', href: '/refunds', icon: '↩' },
      { module: 'settlements', href: '/settlements', icon: '⇄' },
      { module: 'mandates', href: '/mandates', icon: '▣' },
      { module: 'reports', href: '/reports', icon: '▤' },
    ],
  },
  {
    label: 'Developers',
    items: [
      { module: 'apiKeys', href: '/api-keys', icon: '⚿', soon: true },
      { module: 'webhooks', href: '/webhooks', icon: '⚡', soon: true },
      { module: 'sandbox', href: '/sandbox', icon: '⌘', soon: true },
    ],
  },
  {
    label: 'Business',
    items: [
      { module: 'profile', href: '/profile', icon: '◫', soon: true },
      { module: 'team', href: '/team', icon: '◎', soon: true },
      { module: 'audit', href: '/audit-log', icon: '☰', soon: true },
      { module: 'settings', href: '/settings', icon: '⚙' },
    ],
  },
];

export const NAV_ITEMS = NAV.flatMap((g) => g.items);

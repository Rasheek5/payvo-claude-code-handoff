/** Sidebar of docs.payvo.io, in reading order. */
export const NAV = [
  {
    label: 'Get started',
    items: [
      { href: '/', label: 'Overview' },
      { href: '/quickstart', label: 'Quickstart' },
      { href: '/authentication', label: 'Authentication' },
      { href: '/testing', label: 'Testing' },
    ],
  },
  {
    label: 'Guides',
    items: [
      { href: '/checkout', label: 'Hosted checkout' },
      { href: '/sdks', label: 'Web and mobile SDKs' },
      { href: '/payments', label: 'Direct payments' },
      { href: '/webhooks', label: 'Webhooks' },
      { href: '/refunds', label: 'Refunds' },
      { href: '/mandates', label: 'Mandates (eGIRO, NACH)' },
      { href: '/errors', label: 'Errors and limits' },
    ],
  },
  {
    label: 'API reference',
    items: [
      { href: '/reference/checkout-sessions', label: 'Checkout sessions' },
      { href: '/reference/payments', label: 'Payments' },
      { href: '/reference/refunds', label: 'Refunds' },
      { href: '/reference/mandates', label: 'Mandates' },
      { href: '/reference/events', label: 'Webhook events' },
    ],
  },
] as const;

export interface NavItem {
  href: string;
  label: string;
}
export const NAV_ITEMS: readonly NavItem[] = NAV.flatMap((g): readonly NavItem[] => g.items);

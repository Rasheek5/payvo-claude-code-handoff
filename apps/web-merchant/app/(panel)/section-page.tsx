import { notFound } from 'next/navigation';
import { ComingSoon, NoAccess } from '@/components/States';
import { NAV_ITEMS } from '@/lib/nav';
import { canView, requirePanelSession } from '@/lib/session';

/** Placeholder for sections not built yet. */
export async function SectionPage({ href }: { href: string }) {
  const item = NAV_ITEMS.find((i) => i.href === href && i.soon);
  if (!item) notFound();
  const me = await requirePanelSession();
  if (!canView(me, item.module)) return <NoAccess module={item.module} />;
  return <ComingSoon module={item.module} />;
}

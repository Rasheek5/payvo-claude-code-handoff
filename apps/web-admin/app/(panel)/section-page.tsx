import { notFound } from 'next/navigation';
import { ComingSoon, NoAccess } from '@/components/States';
import { NAV_ITEMS } from '@/lib/nav';
import { canView, requireSession } from '@/lib/session';

/** Placeholder for sidebar sections scheduled in later phases. */
export async function SectionPage({ href }: { href: string }) {
  const item = NAV_ITEMS.find((i) => i.href === href && i.comingInPhase !== undefined);
  if (!item) notFound();
  const me = await requireSession();
  if (!canView(me, item.module)) return <NoAccess module={item.module} />;
  return <ComingSoon module={item.module} phase={item.comingInPhase!} />;
}

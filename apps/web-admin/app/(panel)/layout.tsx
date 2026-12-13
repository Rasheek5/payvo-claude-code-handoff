import type { ReactNode } from 'react';
import { AdminShell } from '@/components/AdminShell';
import { requireSession } from '@/lib/session';

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const me = await requireSession();
  return <AdminShell me={me}>{children}</AdminShell>;
}

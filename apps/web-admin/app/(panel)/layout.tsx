import type { ReactNode } from 'react';
import type { MaintenanceStatus } from '@payvo/schemas';
import { AdminShell } from '@/components/AdminShell';
import { serverGet } from '@/lib/server-api';
import { requireSession } from '@/lib/session';

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const [me, maintenance] = await Promise.all([requireSession(), serverGet<MaintenanceStatus>('/admin/settings/status')]);
  return (
    <AdminShell me={me} maintenance={maintenance}>
      {children}
    </AdminShell>
  );
}

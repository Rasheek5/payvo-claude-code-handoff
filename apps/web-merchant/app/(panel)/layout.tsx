import type { ReactNode } from 'react';
import { MerchantShell } from '@/components/MerchantShell';
import { requirePanelSession } from '@/lib/session';

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const me = await requirePanelSession();
  return <MerchantShell me={me}>{children}</MerchantShell>;
}

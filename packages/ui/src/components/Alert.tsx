import type { ReactNode } from 'react';

const ICON = { err: '⚠', info: 'ℹ', warn: '⚠', ok: '✓' } as const;

export function Alert({ tone, icon, children }: { tone: keyof typeof ICON; icon?: ReactNode; children: ReactNode }) {
  return (
    <div className={`alert alert-${tone}`} role={tone === 'err' ? 'alert' : 'status'}>
      <span aria-hidden>{icon ?? ICON[tone]}</span>
      <span>{children}</span>
    </div>
  );
}

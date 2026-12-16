import type { ReactNode } from 'react';
import { EmptyState, PageHeader } from '../components/Page';

/** A page the user's role can't view. `askWho` names who can grant access. */
export function NoAccess({ title, askWho }: { title: string; askWho: string }) {
  return (
    <>
      <PageHeader title={title} />
      <EmptyState icon="🔒" title="You don't have access to this page">
        Your role can&apos;t view {title}. Ask {askWho} if you need access.
      </EmptyState>
    </>
  );
}

export function ComingSoon({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <PageHeader title={title} />
      <EmptyState icon="◔" title="Coming soon">
        {children}
      </EmptyState>
    </>
  );
}

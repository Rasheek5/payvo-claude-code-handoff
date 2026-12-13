import { ADMIN_MODULE_LABELS, type AdminModule } from '@payvo/schemas';
import { EmptyState, PageHeader } from '@payvo/ui';

export function NoAccess({ module }: { module: AdminModule }) {
  return (
    <>
      <PageHeader title={ADMIN_MODULE_LABELS[module]} />
      <EmptyState icon="🔒" title="You don't have access to this page">
        Your role can't view {ADMIN_MODULE_LABELS[module]}. Ask a Super Admin if you need access.
      </EmptyState>
    </>
  );
}

export function ComingSoon({ module, phase }: { module: AdminModule; phase: number | 'later' }) {
  return (
    <>
      <PageHeader title={ADMIN_MODULE_LABELS[module]} />
      <EmptyState icon="◔" title="Coming soon">
        {ADMIN_MODULE_LABELS[module]} is scheduled for{' '}
        {phase === 'later' ? 'a later phase' : `build phase ${phase}`} (docs/06-build-order.md).
      </EmptyState>
    </>
  );
}

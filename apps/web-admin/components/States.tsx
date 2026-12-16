import { ADMIN_MODULE_LABELS, type AdminModule } from '@payvo/schemas';
import { ComingSoon as ComingSoonState, NoAccess as NoAccessState } from '@payvo/ui/panel';

export function NoAccess({ module }: { module: AdminModule }) {
  return <NoAccessState title={ADMIN_MODULE_LABELS[module]} askWho="a Super Admin" />;
}

export function ComingSoon({ module, phase }: { module: AdminModule; phase: number | 'later' }) {
  return (
    <ComingSoonState title={ADMIN_MODULE_LABELS[module]}>
      {ADMIN_MODULE_LABELS[module]} is scheduled for {phase === 'later' ? 'a later phase' : `build phase ${phase}`} (docs/06-build-order.md).
    </ComingSoonState>
  );
}

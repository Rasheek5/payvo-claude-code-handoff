import { EmptyState } from '@payvo/ui';

export function MerchantsTab() {
  return (
    <EmptyState icon="◫" title="No merchant traffic yet">
      Merchants appear here once payments are routed through this vendor (payments core, build phase 4).
    </EmptyState>
  );
}

import { MERCHANT_MODULE_LABELS, type MerchantModule } from '@payvo/schemas';
import { ComingSoon as ComingSoonState, NoAccess as NoAccessState } from '@payvo/ui/panel';

export function NoAccess({ module }: { module: MerchantModule }) {
  return <NoAccessState title={MERCHANT_MODULE_LABELS[module]} askWho="your account Owner" />;
}

export function ComingSoon({ module }: { module: MerchantModule }) {
  return <ComingSoonState title={MERCHANT_MODULE_LABELS[module]}>{MERCHANT_MODULE_LABELS[module]} is on its way to your Payvo dashboard.</ComingSoonState>;
}

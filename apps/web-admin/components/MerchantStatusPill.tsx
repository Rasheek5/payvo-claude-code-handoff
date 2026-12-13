import type { MerchantStatus } from '@payvo/schemas';
import { MERCHANT_STATUS } from '@/lib/payments-format';

export function MerchantStatusPill({ status }: { status: MerchantStatus }) {
  const s = MERCHANT_STATUS[status];
  return <span className={`badge pill-icon ${s.badge}`}>{`${s.icon} ${s.label}`}</span>;
}

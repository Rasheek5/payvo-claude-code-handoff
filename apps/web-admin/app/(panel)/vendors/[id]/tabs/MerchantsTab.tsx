import Link from 'next/link';
import type { VendorDetail } from '@payvo/schemas';
import { Card, EmptyState, formatRelative } from '@payvo/ui';

export function MerchantsTab({ vendor }: { vendor: VendorDetail }) {
  if (vendor.merchants.length === 0) {
    return (
      <EmptyState icon="◫" title="No merchant traffic yet">
        Merchants appear here once this vendor accepts their payments.
      </EmptyState>
    );
  }
  return (
    <Card title="Merchants" subtitle="By number of payments this vendor accepted.">
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Merchant</th>
              <th>Payments</th>
              <th>Last payment</th>
            </tr>
          </thead>
          <tbody>
            {vendor.merchants.map((m) => (
              <tr key={m.id}>
                <td className="td-bold">
                  <Link href={`/merchants/${m.id}?tab=payments`}>{m.legalName}</Link>
                </td>
                <td className="td-mono">{m.payments}</td>
                <td className="td-mono">{formatRelative(m.lastPaymentAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

import { formatMoney, type PaymentMode, type VolumeLine } from '@payvo/schemas';

/**
 * Succeeded payment volume for a table cell: the largest live currency, a count of any other
 * live currencies, and test volume underneath. Currencies are never added together (no FX).
 */
export function VolumeCell({ volume }: { volume: Record<PaymentMode, VolumeLine[]> }) {
  const [live, ...moreLive] = volume.live;
  const [test, ...moreTest] = volume.test;
  return (
    <>
      <div className="td-bold mono">{live ? formatMoney(live.amount, live.currency) : '—'}</div>
      {moreLive.length > 0 && (
        <div className="td-sub">
          +{moreLive.length} more {moreLive.length === 1 ? 'currency' : 'currencies'}
        </div>
      )}
      {test && (
        <div className="td-sub">
          Test · {formatMoney(test.amount, test.currency)}
          {moreTest.length > 0 && ` +${moreTest.length}`}
        </div>
      )}
    </>
  );
}

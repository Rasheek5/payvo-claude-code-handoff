import Link from 'next/link';
import {
  PAYMENT_METHOD_INFO,
  REVENUE_GRANULARITIES,
  type RevenueGranularity,
  type RevenueView,
} from '@payvo/schemas';
import { Card } from '@payvo/ui';
import { barHeights, compactMoney, count } from '@/lib/insights-format';
import { formatMoney } from '@/lib/payments-format';

const GRANULARITY_LABELS: Record<RevenueGranularity, string> = {
  hourly: 'Last 24 hours',
  daily: 'Last 14 days',
  weekly: 'Last 12 weeks',
};

function pointLabel(iso: string, g: RevenueGranularity) {
  const d = new Date(iso);
  if (g === 'hourly') return d.toLocaleTimeString('en-GB', { hour: '2-digit', timeZone: 'UTC' });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/**
 * Live Activity → Revenue & Costs (docs/03 item 5). Merchant volume per currency, vendor fees
 * at cost (owner decision: merchants carry them, no markup) and Payvo's subscription revenue.
 */
export function RevenueCosts({
  view: v,
  params,
}: {
  view: RevenueView;
  params: Record<string, string | undefined>;
}) {
  const href = (change: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, val] of Object.entries({ ...params, ...change })) if (val) q.set(k, val);
    return `/live?${q}`;
  };
  const g = v.series.granularity;
  const heights = barHeights(v.series.points.map((p) => p.amount));
  const row = v.byCurrency.find((c) => c.currency === v.currency);
  // Label every bar for 14 days; every few for 24 hours / 12 weeks so labels stay readable.
  const labelEvery = g === 'hourly' ? 3 : g === 'weekly' ? 2 : 1;

  return (
    <>
      <div className="filters">
        <span className="filters-label">Currency</span>
        {v.currencies.map((c) => (
          <Link key={c} href={href({ currency: c })} className={`fbtn${c === v.currency ? ' active' : ''}`} aria-current={c === v.currency ? 'true' : undefined}>
            {c}
          </Link>
        ))}
        {v.currencies.length === 0 && <span className="td-sub">No payments in the last 30 days.</span>}
      </div>

      <div className="g4">
        <div className="sc">
          <div className="sc-label">Volume (30 days)</div>
          <div className="sc-val violet">{compactMoney(row?.volume ?? 0, v.currency)}</div>
          <div className="sc-change flat">{count(row?.count ?? 0)} succeeded payments</div>
        </div>
        <div className="sc">
          <div className="sc-label">Vendor costs</div>
          <div className="sc-val amber">{compactMoney(row?.vendorFees ?? 0, v.currency)}</div>
          <div className="sc-change flat">Charged to merchants at cost</div>
        </div>
        <div className="sc">
          <div className="sc-label">Refunded</div>
          <div className="sc-val red">{compactMoney(row?.refunds ?? 0, v.currency)}</div>
          <div className="sc-change flat">Succeeded refunds</div>
        </div>
        <div className="sc">
          <div className="sc-label">Payvo revenue</div>
          <div className="sc-val green">{compactMoney(v.subscriptionRevenue, v.currency)}</div>
          <div className="sc-change flat">Subscription invoices paid</div>
        </div>
      </div>

      <Card
        title="Volume"
        subtitle={`${GRANULARITY_LABELS[g]} · ${v.currency}`}
        actions={
          <nav className="seg" aria-label="Granularity">
            {REVENUE_GRANULARITIES.map((x) => (
              <Link key={x} href={href({ granularity: x === 'daily' ? undefined : x })} className={x === g ? 'on' : undefined} aria-current={x === g ? 'true' : undefined}>
                {x[0]!.toUpperCase() + x.slice(1)}
              </Link>
            ))}
          </nav>
        }
      >
        <div className="card-body">
          <div className="chart-area" style={{ height: 140 }} role="img" aria-label={`${v.currency} volume, ${GRANULARITY_LABELS[g].toLowerCase()}`}>
            {v.series.points.map((p, i) => (
              <div
                key={p.start}
                className={`bar${i === v.series.points.length - 1 ? ' cur' : ''}`}
                style={{ height: `${heights[i]}%` }}
                title={`${pointLabel(p.start, g)}: ${formatMoney(p.amount, v.currency)} · ${count(p.count)} payments`}
              />
            ))}
          </div>
          <div className="chart-xlabels">
            {v.series.points.map((p, i) => (
              <div key={p.start} className={`xl${i === v.series.points.length - 1 ? ' cur' : ''}`}>
                {i % labelEvery === 0 || i === v.series.points.length - 1 ? pointLabel(p.start, g) : ''}
              </div>
            ))}
          </div>
        </div>
      </Card>

      <div className="g2">
        <Card title="By vendor" subtitle={`Last 30 days · ${v.currency}`}>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Vendor</th>
                  <th>Payments</th>
                  <th>Volume</th>
                  <th>Vendor fees</th>
                </tr>
              </thead>
              <tbody>
                {v.byVendor.map((r) => (
                  <tr key={r.vendorId}>
                    <td className="td-bold">{r.name}</td>
                    <td className="mono">{count(r.count)}</td>
                    <td className="mono nowrap">{formatMoney(r.volume, v.currency)}</td>
                    <td className="mono nowrap">{formatMoney(r.vendorFees, v.currency)}</td>
                  </tr>
                ))}
                {v.byVendor.length === 0 && (
                  <tr>
                    <td colSpan={4} className="tbl-empty">
                      No {v.currency} payments in the last 30 days.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title="Vendor health" subtitle="Last 24 hours of health checks">
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Vendor</th>
                  <th>Uptime</th>
                  <th>Response</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {v.vendorHealth.map((h) => (
                  <tr key={h.id}>
                    <td className="td-bold">{h.name}</td>
                    <td className="mono">{h.uptime === null ? '—' : `${h.uptime.toFixed(1)}%`}</td>
                    <td className="mono">{h.latencyMs === null ? '—' : `${h.latencyMs}ms`}</td>
                    <td>
                      <span className={`badge ${{ live: 'b-green', slow: 'b-amber', down: 'b-red', unknown: 'b-gray' }[h.status]}`}>
                        {{ live: 'Live', slow: 'Slow', down: 'Down', unknown: 'No checks' }[h.status]}
                      </span>
                    </td>
                  </tr>
                ))}
                {v.vendorHealth.length === 0 && (
                  <tr>
                    <td colSpan={4} className="tbl-empty">
                      No active vendors.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Card title="Vendor processing costs" subtitle="Last 30 days · fees as stored on each payment at processing time">
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Vendor</th>
                <th>Method</th>
                <th>Payments</th>
                <th>Volume</th>
                <th>Fees</th>
                <th>Effective rate</th>
              </tr>
            </thead>
            <tbody>
              {v.vendorCosts.map((c) => (
                <tr key={`${c.vendor}:${c.method}:${c.currency}`}>
                  <td className="td-bold">{c.vendor}</td>
                  <td>
                    <span className="mpill">{c.method}</span>{' '}
                    <span className="td-sub">{PAYMENT_METHOD_INFO[c.method].label}</span>
                  </td>
                  <td className="mono">{count(c.count)}</td>
                  <td className="mono nowrap">{formatMoney(c.volume, c.currency)}</td>
                  <td className="mono nowrap">{formatMoney(c.fees, c.currency)}</td>
                  <td className="mono">{c.effectiveRate}%</td>
                </tr>
              ))}
              {v.vendorCosts.length === 0 && (
                <tr>
                  <td colSpan={6} className="tbl-empty">
                    No vendor fees in the last 30 days.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

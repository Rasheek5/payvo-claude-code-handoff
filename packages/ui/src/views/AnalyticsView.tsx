import { COUNTRY_FLAGS, COUNTRY_NAMES, PAYMENT_METHOD_INFO, type AnalyticsView as Analytics, type PaymentMode } from '@payvo/schemas';
import { Card } from '../components/Page';
import { SERIES_COLOURS, Stat } from './InsightCards';
import { changeText, compactCount, compactMoney, count, pctChange, percent, pointsText } from './insights-format';
import { ModeCurrencyBar } from './ModeCurrencyBar';
import { SelectNav } from './SelectNav';

const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * Analytics (payvo-admin-v3 #panel-analytics): one month's volume, transactions, average and
 * success rate against the same days of the month before, by country and payment method.
 * The page at /analytics in both panels; `subtitle` says whose figures they are.
 */
export function AnalyticsView({ view: a, mode, params, subtitle }: { view: Analytics; mode: PaymentMode; params: { currency?: string; month?: string }; subtitle: string }) {
  const monthHref = (m: string) => {
    const s = new URLSearchParams();
    if (params.currency) s.set('currency', params.currency);
    if (mode === 'test') s.set('mode', 'test');
    s.set('month', m);
    return `/analytics?${s}`;
  };
  const volume = changeText(pctChange(a.volume.value, a.volume.previous), 'last month');
  const tx = changeText(pctChange(a.transactions.value, a.transactions.previous), 'last month');
  const rate = pointsText(a.successRate.value, a.successRate.previous);
  const avgDelta = a.avgTransaction.value !== null && a.avgTransaction.previous !== null ? a.avgTransaction.value - a.avgTransaction.previous : null;
  const maxCountry = Math.max(...a.byCountry.map((c) => c.sharePct), 1);

  return (
    <>
      <header className="ph">
        <div>
          <h1 className="ph-title">Analytics</h1>
          <p className="ph-sub">
            {subtitle}
            {mode === 'test' ? ' (test mode)' : ''}.
          </p>
        </div>
        <div className="ph-actions">
          <SelectNav label="Month" value={a.month} options={a.months.map((m) => ({ value: m, label: monthName(m), href: monthHref(m) }))} />
          <ModeCurrencyBar path="/analytics" params={params} mode={mode} currency={a.currency} currencies={a.currencies} />
        </div>
      </header>

      <div className="g4">
        <Stat label="Total Volume" tone="violet" value={compactMoney(a.volume.value, a.currency)} change={volume.text} trend={volume.trend} />
        <Stat label="Transactions" value={compactCount(a.transactions.value)} change={tx.text} trend={tx.trend} />
        <Stat
          label="Avg Transaction"
          tone="amber"
          value={a.avgTransaction.value === null ? '—' : compactMoney(a.avgTransaction.value, a.currency)}
          change={avgDelta === null ? '—' : avgDelta === 0 ? 'No change' : `${avgDelta > 0 ? '↑' : '↓'} ${compactMoney(Math.abs(avgDelta), a.currency)}`}
          trend={avgDelta === null || avgDelta === 0 ? 'flat' : avgDelta > 0 ? 'up' : 'dn'}
        />
        <Stat label="Success Rate" tone="green" value={percent(a.successRate.value)} change={rate.text} trend={rate.trend} />
      </div>

      <div className="g2">
        <Card title="Transactions by Country" subtitle="Share of succeeded payments; volume in local currency">
          <div className="card-body">
            {a.byCountry.map((c, i) => (
              <div key={c.country} className="pbar-row">
                <div className="pbar-meta">
                  <span className="pbar-label">
                    {COUNTRY_FLAGS[c.country]} {COUNTRY_NAMES[c.country]}
                  </span>
                  <span className="pbar-val mono">
                    {compactMoney(c.volume, c.currency)} · {count(c.count)}
                  </span>
                </div>
                <div className="pbar-track">
                  <div className="pbar-fill" style={{ width: `${(c.sharePct / maxCountry) * 100}%`, background: SERIES_COLOURS[i % SERIES_COLOURS.length] }} />
                </div>
              </div>
            ))}
            {a.byCountry.length === 0 && <div className="td-sub">No payments in {monthName(a.month)}.</div>}
          </div>
        </Card>
        <Card title="Top Payment Methods" subtitle="Share of succeeded payments">
          <div className="card-body">
            {a.byMethod.map((m, i) => (
              <div key={m.method} className="pbar-row">
                <div className="pbar-meta">
                  <span className="pbar-label">
                    <span className="mpill">{m.method}</span> <span className="td-sub">{PAYMENT_METHOD_INFO[m.method].label}</span>
                  </span>
                  <span className="pbar-val">{Math.round(m.sharePct)}%</span>
                </div>
                <div className="pbar-track">
                  <div className="pbar-fill" style={{ width: `${m.sharePct}%`, background: SERIES_COLOURS[i % SERIES_COLOURS.length] }} />
                </div>
              </div>
            ))}
            {a.byMethod.length === 0 && <div className="td-sub">No payments in {monthName(a.month)}.</div>}
          </div>
        </Card>
      </div>
    </>
  );
}

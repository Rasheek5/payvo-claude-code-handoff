import type { Metadata } from 'next';
import {
  COUNTRY_FLAGS,
  COUNTRY_NAMES,
  PAYMENT_METHOD_INFO,
  type AnalyticsView,
} from '@payvo/schemas';
import { Card, PageHeader } from '@payvo/ui';
import { ModeCurrencyBar } from '@/components/ModeCurrencyBar';
import { SelectNav } from '@/components/SelectNav';
import { NoAccess } from '@/components/States';
import {
  changeText,
  compactCount,
  compactMoney,
  count,
  parseMode,
  pctChange,
  percent,
  pointsText,
} from '@/lib/insights-format';
import { serverGet } from '@/lib/server-api';
import { canView, requireSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Analytics' };

type Search = Promise<{ mode?: string; currency?: string; month?: string }>;

const COLOURS = ['var(--violet)', 'var(--blue)', 'var(--emerald)', 'var(--amber)', 'var(--coral)', '#8B5CF6', 'var(--text-4)'];
const monthName = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * Analytics (payvo-admin-v3 #panel-analytics): one month's volume, transactions, average and
 * success rate against the same days of the month before, by country and payment method.
 */
export default async function AnalyticsPage({ searchParams }: { searchParams: Search }) {
  const me = await requireSession();
  if (!canView(me, 'analytics')) return <NoAccess module="analytics" />;
  const params = await searchParams;
  const mode = parseMode(params.mode);
  const q = new URLSearchParams({ mode });
  if (params.currency && /^[A-Z]{3}$/.test(params.currency)) q.set('currency', params.currency);
  if (params.month && /^\d{4}-\d{2}$/.test(params.month)) q.set('month', params.month);
  const a = await serverGet<AnalyticsView>(`/admin/insights/analytics?${q}`);

  const monthHref = (m: string) => {
    const s = new URLSearchParams(q);
    s.delete('mode');
    if (mode === 'test') s.set('mode', 'test');
    s.set('month', m);
    return `/analytics?${s}`;
  };
  const volume = changeText(pctChange(a.volume.value, a.volume.previous), 'last month');
  const tx = changeText(pctChange(a.transactions.value, a.transactions.previous), 'last month');
  const rate = pointsText(a.successRate.value, a.successRate.previous);
  const avgDelta =
    a.avgTransaction.value !== null && a.avgTransaction.previous !== null ? a.avgTransaction.value - a.avgTransaction.previous : null;
  const maxCountry = Math.max(...a.byCountry.map((c) => c.sharePct), 1);

  return (
    <>
      <header className="ph">
        <div>
          <h1 className="ph-title">Analytics</h1>
          <p className="ph-sub">Platform-wide volume and growth metrics{mode === 'test' ? ' (test mode)' : ''}.</p>
        </div>
        <div className="ph-actions">
          <SelectNav label="Month" value={a.month} options={a.months.map((m) => ({ value: m, label: monthName(m), href: monthHref(m) }))} />
          <ModeCurrencyBar path="/analytics" params={{ month: params.month, currency: params.currency }} mode={mode} currency={a.currency} currencies={a.currencies} />
        </div>
      </header>

      <div className="g4">
        <div className="sc">
          <div className="sc-label">Total Volume</div>
          <div className="sc-val violet">{compactMoney(a.volume.value, a.currency)}</div>
          <div className={`sc-change ${volume.trend}`}>{volume.text}</div>
        </div>
        <div className="sc">
          <div className="sc-label">Transactions</div>
          <div className="sc-val">{compactCount(a.transactions.value)}</div>
          <div className={`sc-change ${tx.trend}`}>{tx.text}</div>
        </div>
        <div className="sc">
          <div className="sc-label">Avg Transaction</div>
          <div className="sc-val amber">{a.avgTransaction.value === null ? '—' : compactMoney(a.avgTransaction.value, a.currency)}</div>
          <div className={`sc-change ${avgDelta === null || avgDelta === 0 ? 'flat' : avgDelta > 0 ? 'up' : 'dn'}`}>
            {avgDelta === null ? '—' : avgDelta === 0 ? 'No change' : `${avgDelta > 0 ? '↑' : '↓'} ${compactMoney(Math.abs(avgDelta), a.currency)}`}
          </div>
        </div>
        <div className="sc">
          <div className="sc-label">Success Rate</div>
          <div className="sc-val green">{percent(a.successRate.value)}</div>
          <div className={`sc-change ${rate.trend}`}>{rate.text}</div>
        </div>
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
                  <div className="pbar-fill" style={{ width: `${(c.sharePct / maxCountry) * 100}%`, background: COLOURS[i % COLOURS.length] }} />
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
                  <div className="pbar-fill" style={{ width: `${m.sharePct}%`, background: COLOURS[i % COLOURS.length] }} />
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

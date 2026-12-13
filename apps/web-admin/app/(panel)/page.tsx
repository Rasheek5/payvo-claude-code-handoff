import type { Metadata } from 'next';
import Link from 'next/link';
import {
  COUNTRY_FLAGS,
  COUNTRY_NAMES,
  type DashboardView,
  type VendorHealthRow,
} from '@payvo/schemas';
import { Card, initials } from '@payvo/ui';
import { ModeCurrencyBar } from '@/components/ModeCurrencyBar';
import { NoAccess } from '@/components/States';
import {
  barHeights,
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

export const metadata: Metadata = { title: 'Dashboard' };

type Search = Promise<{ mode?: string; currency?: string }>;

const VENDOR_STATUS: Record<
  VendorHealthRow['status'],
  { dot: string; badge: string; label: string; fill: string }
> = {
  live: { dot: 'sdot-green', badge: 'b-green', label: 'Live', fill: 'var(--emerald)' },
  slow: { dot: 'sdot-amber', badge: 'b-amber', label: 'Slow', fill: 'var(--amber)' },
  down: { dot: 'sdot-red', badge: 'b-red', label: 'Down', fill: 'var(--coral)' },
  unknown: { dot: 'sdot-gray', badge: 'b-gray', label: 'No checks', fill: 'var(--border2)' },
};
const RANK = ['gold', 'silver', 'bronze'];
const COUNTRY_COLOURS = [
  'var(--violet)',
  'var(--blue)',
  'var(--emerald)',
  'var(--amber)',
  'var(--coral)',
  '#8B5CF6',
  'var(--text-4)',
];

const greeting = (hour: number) =>
  hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
const weekday = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });

/** Dashboard (payvo-admin-v3 #panel-dashboard): today's platform overview. */
export default async function DashboardPage({ searchParams }: { searchParams: Search }) {
  const me = await requireSession();
  if (!canView(me, 'dashboard')) return <NoAccess module="dashboard" />;
  const params = await searchParams;
  const mode = parseMode(params.mode);
  const q = new URLSearchParams({ mode });
  if (params.currency && /^[A-Z]{3}$/.test(params.currency)) q.set('currency', params.currency);
  const d = await serverGet<DashboardView>(`/admin/insights/dashboard?${q}`);

  const firstName = me.user.fullName?.split(' ')[0];
  const merchantsChange = d.merchants.newThisMonth - d.merchants.newLastMonth;
  const today = changeText(pctChange(d.volumeToday.value, d.volumeToday.previous), 'yesterday');
  const heights = barHeights(d.volume7d.map((v) => v.amount));
  const weekTotal = d.volume7d.reduce((sum, v) => sum + v.amount, 0);
  const pending = d.pendingConfirmations.payments + d.pendingConfirmations.applications;
  const q7 = d.quick;
  const txn = changeText(
    pctChange(q7.transactionsMtd.value, q7.transactionsMtd.previous),
    'last month',
  );
  const success = pointsText(q7.successRate.value, q7.successRate.previous);
  const churnDelta = q7.churnMtd.value - q7.churnMtd.previous;
  const anyDown = d.vendorHealth.some((v) => v.status === 'down' || v.status === 'slow');
  const monthLabel = new Date().toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  return (
    <>
      <header className="ph">
        <div>
          <h1 className="ph-title">
            {greeting(new Date().getHours())}
            {firstName ? `, ${firstName}` : ''} 👋
          </h1>
          <p className="ph-sub">
            Here&apos;s your platform overview for today{mode === 'test' ? ' (test mode)' : ''}.
          </p>
        </div>
        <ModeCurrencyBar
          path="/"
          params={params}
          mode={mode}
          currency={d.currency}
          currencies={d.currencies}
        />
      </header>

      <div className="g4">
        <div className="sc">
          <div className="sc-label">
            Total Merchants<span className="sc-icon">◉</span>
          </div>
          <div className="sc-val violet">{count(d.merchants.total)}</div>
          <div className={`sc-change ${d.merchants.newThisMonth > 0 ? 'up' : 'flat'}`}>
            Approved · {d.merchants.newThisMonth} new this month
            {merchantsChange !== 0 &&
              ` (${merchantsChange > 0 ? '+' : ''}${merchantsChange} vs last)`}
          </div>
        </div>
        <div className="sc">
          <div className="sc-label">
            Volume Today<span className="sc-icon">◈</span>
          </div>
          <div className="sc-val">{compactMoney(d.volumeToday.value, d.currency)}</div>
          <div className={`sc-change ${today.trend}`}>{today.text}</div>
        </div>
        <div className="sc">
          <div className="sc-label">
            Pending Confirms<span className="sc-icon">✓</span>
          </div>
          <div className="sc-val amber">
            <Link href="/confirmations?tab=payments" className="plain-link">
              {count(pending)}
            </Link>
          </div>
          <div className={`sc-change ${d.pendingConfirmations.newLastHour > 0 ? 'dn' : 'flat'}`}>
            {d.pendingConfirmations.payments} payments · {d.pendingConfirmations.applications}{' '}
            applications
          </div>
        </div>
        <div className="sc">
          <div className="sc-label">
            MRR<span className="sc-icon">↻</span>
          </div>
          <div className="sc-val violet">
            {d.mrr === null ? '—' : compactMoney(d.mrr, d.currency)}
          </div>
          <div className="sc-change flat">Subscriptions billed in {d.currency}</div>
        </div>
      </div>

      <div className="g2">
        <Card
          title="Transaction Volume"
          subtitle={`Last 7 days · ${compactMoney(weekTotal, d.currency)} total`}
        >
          <div className="card-body">
            <div
              className="chart-area"
              role="img"
              aria-label={`Daily ${d.currency} volume, last 7 days`}
            >
              {d.volume7d.map((v, i) => (
                <div
                  key={v.date}
                  className={`bar${i === d.volume7d.length - 1 ? ' cur' : ''}`}
                  style={{ height: `${heights[i]}%` }}
                  title={`${v.date}: ${compactMoney(v.amount, d.currency)} · ${count(v.count)} payments`}
                />
              ))}
            </div>
            <div className="chart-xlabels">
              {d.volume7d.map((v, i) => (
                <div key={v.date} className={`xl${i === d.volume7d.length - 1 ? ' cur' : ''}`}>
                  {i === d.volume7d.length - 1 ? 'Today' : weekday(v.date)}
                </div>
              ))}
            </div>
          </div>
        </Card>

        <Card title="Quick Stats Summary" actions={<span className="card-sub">{monthLabel}</span>}>
          <div className="card-body">
            <div className="qs-grid">
              <div className="qs-item">
                <div className="qs-val mono" style={{ color: 'var(--violet)' }}>
                  {d.mrr === null ? '—' : compactMoney(d.mrr, d.currency)}
                </div>
                <div className="qs-label">MRR</div>
              </div>
              <div className="qs-item">
                <div className="qs-val">{q7.churnMtd.value}</div>
                <div className="qs-label">Churn MTD</div>
                <div className={`qs-change ${churnDelta > 0 ? 'dn' : churnDelta < 0 ? 'up' : ''}`}>
                  {churnDelta === 0
                    ? 'Same as last month'
                    : `${churnDelta > 0 ? '↑' : '↓'} ${Math.abs(churnDelta)} from last mo`}
                </div>
              </div>
              <div className="qs-item">
                <div className="qs-val" style={{ color: 'var(--emerald)' }}>
                  {percent(q7.successRate.value)}
                </div>
                <div className="qs-label">Success Rate</div>
                <div className={`qs-change ${success.trend}`}>{success.text}</div>
              </div>
              <div className="qs-item">
                <div className="qs-val">{compactCount(q7.transactionsMtd.value)}</div>
                <div className="qs-label">Transactions MTD</div>
                <div className={`qs-change ${txn.trend}`}>{txn.text}</div>
              </div>
              <div className="qs-item">
                <div className="qs-val mono" style={{ color: 'var(--amber)' }}>
                  {q7.avgTransaction.value === null
                    ? '—'
                    : compactMoney(q7.avgTransaction.value, d.currency)}
                </div>
                <div className="qs-label">Avg Transaction</div>
                {q7.avgTransaction.previous !== null && (
                  <div className="qs-change">
                    Last month {compactMoney(q7.avgTransaction.previous, d.currency)}
                  </div>
                )}
              </div>
              <div className="qs-item">
                <div className="qs-val">{q7.renewalsThisWeek}</div>
                <div className="qs-label">Renewals this week</div>
              </div>
            </div>
          </div>
        </Card>
      </div>

      <div className="g2">
        <Card
          title="Vendor Health Status"
          actions={
            <span className={`online-dot${anyDown ? ' paused' : ''}`}>
              {d.vendorHealth.length === 0
                ? 'No active vendors'
                : anyDown
                  ? 'Some vendors degraded'
                  : 'All systems operational'}
            </span>
          }
        >
          <div className="card-body flush">
            {d.vendorHealth.map((v) => {
              const s = VENDOR_STATUS[v.status];
              return (
                <div key={v.id} className="vh-row">
                  <span className={`sdot ${s.dot}`} aria-hidden />
                  <div className="vh-logo" aria-hidden>
                    {v.countries[0] ? COUNTRY_FLAGS[v.countries[0]] : '⬡'}
                  </div>
                  <div>
                    <div className="vh-name">
                      <Link href={`/vendors/${v.id}`} className="plain-link">
                        {v.name}
                      </Link>
                    </div>
                    <div className="vh-country">
                      {v.countries.map((c) => COUNTRY_NAMES[c]).join(', ')}
                    </div>
                  </div>
                  <div className="vh-metrics">
                    <div className="vh-metric">
                      <div className="vh-metric-val">{percent(v.uptime)}</div>
                      <div className="vh-metric-lbl">Uptime (24h)</div>
                      <div className="vh-uptime-bar">
                        <div
                          className="vh-uptime-fill"
                          style={{ width: `${v.uptime ?? 0}%`, background: s.fill }}
                        />
                      </div>
                    </div>
                    <div className="vh-metric">
                      <div className="vh-metric-val">
                        {v.latencyMs === null ? '—' : `${v.latencyMs}ms`}
                      </div>
                      <div className="vh-metric-lbl">Response</div>
                    </div>
                    <span className={`badge ${s.badge}`}>{s.label}</span>
                  </div>
                </div>
              );
            })}
            {d.vendorHealth.length === 0 && <div className="act-empty">No active vendors yet.</div>}
          </div>
        </Card>

        <Card
          title="Top Performing Merchants"
          actions={<span className="card-sub">By {d.currency} volume this month</span>}
        >
          <div className="card-body flush">
            {d.topMerchants.map((m, i) => {
              const change = m.changePct === null ? null : Math.round(m.changePct);
              return (
                <div key={m.id} className="tm-row">
                  <div className={`tm-rank ${RANK[i] ?? ''}`}>{i + 1}</div>
                  <div className="m-ava">{initials(m.legalName)}</div>
                  <div>
                    <div className="tm-name">
                      <Link href={`/merchants/${m.id}`} className="plain-link">
                        {m.legalName}
                      </Link>
                    </div>
                    <div className="tm-country">
                      {COUNTRY_FLAGS[m.country]} {COUNTRY_NAMES[m.country]}
                    </div>
                  </div>
                  <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
                    <div className="tm-vol">{compactMoney(m.volume, m.currency)}</div>
                    <div
                      className={`tm-change ${change === null || change === 0 ? '' : change > 0 ? 'up' : 'dn'}`}
                    >
                      {change === null ? 'New' : `${change >= 0 ? '↑' : '↓'} ${Math.abs(change)}%`}
                    </div>
                  </div>
                </div>
              );
            })}
            {d.topMerchants.length === 0 && (
              <div className="act-empty">No payments this month yet.</div>
            )}
          </div>
        </Card>
      </div>

      <Card
        title="Transactions by Country"
        actions={
          <span className="card-sub">{monthLabel} · each country in its local currency</span>
        }
      >
        <div className="card-body">
          <div className="country-grid">
            {d.byCountry.map((c, i) => (
              <div key={c.country}>
                <div className="pbar-meta">
                  <span className="pbar-label">
                    {COUNTRY_FLAGS[c.country]} {COUNTRY_NAMES[c.country]}
                  </span>
                </div>
                <div className="country-vol">{compactMoney(c.volume, c.currency)}</div>
                <div className="pbar-track">
                  <div
                    className="pbar-fill"
                    style={{
                      width: `${c.sharePct}%`,
                      background: COUNTRY_COLOURS[i % COUNTRY_COLOURS.length],
                    }}
                  />
                </div>
                <div className="country-meta">
                  {count(c.count)} payments · {Math.round(c.sharePct)}% of total
                </div>
                {c.changePct !== null && (
                  <div className={`country-meta ${c.changePct >= 0 ? 'up' : 'dn'}`}>
                    {c.changePct >= 0 ? '↑' : '↓'} {Math.abs(Math.round(c.changePct))}%
                  </div>
                )}
              </div>
            ))}
            {d.byCountry.length === 0 && <div className="td-sub">No payments this month yet.</div>}
          </div>
        </div>
      </Card>
    </>
  );
}

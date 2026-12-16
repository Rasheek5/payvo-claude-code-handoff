import type { Metadata } from 'next';
import Link from 'next/link';
import {
  COUNTRY_FLAGS,
  COUNTRY_NAMES,
  type DashboardView,
  type VendorHealthRow,
} from '@payvo/schemas';
import { Card, initials } from '@payvo/ui';
import {
  CountriesCard,
  ModeCurrencyBar,
  QuickStat,
  Stat,
  VolumeWeekCard,
  changeText,
  compactCount,
  compactMoney,
  count,
  currentMonthLabel,
  greeting,
  insightsQuery,
  parseMode,
  pctChange,
  percent,
  pointsText,
} from '@payvo/ui/views';
import { NoAccess } from '@/components/States';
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
/** Dashboard (payvo-admin-v3 #panel-dashboard): today's platform overview. */
export default async function DashboardPage({ searchParams }: { searchParams: Search }) {
  const me = await requireSession();
  if (!canView(me, 'dashboard')) return <NoAccess module="dashboard" />;
  const params = await searchParams;
  const mode = parseMode(params.mode);
  const d = await serverGet<DashboardView>(`/admin/insights/dashboard?${insightsQuery(params, mode)}`);

  const firstName = me.user.fullName?.split(' ')[0];
  const merchantsChange = d.merchants.newThisMonth - d.merchants.newLastMonth;
  const today = changeText(pctChange(d.volumeToday.value, d.volumeToday.previous), 'yesterday');
  const pending = d.pendingConfirmations.payments + d.pendingConfirmations.applications;
  const q7 = d.quick;
  const txn = changeText(
    pctChange(q7.transactionsMtd.value, q7.transactionsMtd.previous),
    'last month',
  );
  const success = pointsText(q7.successRate.value, q7.successRate.previous);
  const churnDelta = q7.churnMtd.value - q7.churnMtd.previous;
  const anyDown = d.vendorHealth.some((v) => v.status === 'down' || v.status === 'slow');
  const monthLabel = currentMonthLabel();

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
        <Stat
          label="Total Merchants"
          icon="◉"
          tone="violet"
          value={count(d.merchants.total)}
          change={`Approved · ${d.merchants.newThisMonth} new this month${merchantsChange !== 0 ? ` (${merchantsChange > 0 ? '+' : ''}${merchantsChange} vs last)` : ''}`}
          trend={d.merchants.newThisMonth > 0 ? 'up' : 'flat'}
        />
        <Stat label="Volume Today" icon="◈" value={compactMoney(d.volumeToday.value, d.currency)} change={today.text} trend={today.trend} />
        <Stat
          label="Pending Confirms"
          icon="✓"
          tone="amber"
          value={
            <Link href="/confirmations?tab=payments" className="plain-link">
              {count(pending)}
            </Link>
          }
          change={`${d.pendingConfirmations.payments} payments · ${d.pendingConfirmations.applications} applications`}
          trend={d.pendingConfirmations.newLastHour > 0 ? 'dn' : 'flat'}
        />
        <Stat label="MRR" icon="↻" tone="violet" value={d.mrr === null ? '—' : compactMoney(d.mrr, d.currency)} change={`Subscriptions billed in ${d.currency}`} />
      </div>

      <div className="g2">
        <VolumeWeekCard days={d.volume7d} currency={d.currency} />

        <Card title="Quick Stats Summary" actions={<span className="card-sub">{monthLabel}</span>}>
          <div className="card-body">
            <div className="qs-grid">
              <QuickStat label="MRR" mono colour="var(--violet)" value={d.mrr === null ? '—' : compactMoney(d.mrr, d.currency)} />
              <QuickStat
                label="Churn MTD"
                value={q7.churnMtd.value}
                change={churnDelta === 0 ? 'Same as last month' : `${churnDelta > 0 ? '↑' : '↓'} ${Math.abs(churnDelta)} from last mo`}
                trend={churnDelta > 0 ? 'dn' : churnDelta < 0 ? 'up' : ''}
              />
              <QuickStat label="Success Rate" colour="var(--emerald)" value={percent(q7.successRate.value)} change={success.text} trend={success.trend} />
              <QuickStat label="Transactions MTD" value={compactCount(q7.transactionsMtd.value)} change={txn.text} trend={txn.trend} />
              <QuickStat
                label="Avg Transaction"
                mono
                colour="var(--amber)"
                value={q7.avgTransaction.value === null ? '—' : compactMoney(q7.avgTransaction.value, d.currency)}
                change={q7.avgTransaction.previous !== null ? `Last month ${compactMoney(q7.avgTransaction.previous, d.currency)}` : undefined}
              />
              <QuickStat label="Renewals this week" value={q7.renewalsThisWeek} />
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

      <CountriesCard countries={d.byCountry} monthLabel={monthLabel} />
    </>
  );
}

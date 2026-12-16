import type { Metadata } from 'next';
import Link from 'next/link';
import { formatMoney, type MerchantDashboardView } from '@payvo/schemas';
import { Card, billingDate } from '@payvo/ui';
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
import { canView, panelGet, requirePanelSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Dashboard' };

type Search = Promise<{ mode?: string; currency?: string }>;

/** Dashboard: the admin dashboard's layout and cards, with the merchant's own day, month and payouts. */
export default async function DashboardPage({ searchParams }: { searchParams: Search }) {
  const me = await requirePanelSession();
  if (!canView(me, 'dashboard')) return <NoAccess module="dashboard" />;
  const params = await searchParams;
  const mode = parseMode(params.mode);
  const d = await panelGet<MerchantDashboardView>(`/merchant/insights/dashboard?${insightsQuery(params, mode)}`);

  const firstName = me.user.fullName?.split(' ')[0];
  const today = changeText(pctChange(d.volumeToday.value, d.volumeToday.previous), 'yesterday');
  const success = pointsText(d.quick.successRate.value, d.quick.successRate.previous);
  const txn = changeText(pctChange(d.quick.transactionsMtd.value, d.quick.transactionsMtd.previous), 'last month');
  const [owed, ...moreOwed] = d.payoutsOwed;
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
            Here&apos;s how {me.merchant.legalName} is doing today{mode === 'test' ? ' (test mode)' : ''}.
          </p>
        </div>
        <ModeCurrencyBar path="/" params={params} mode={mode} currency={d.currency} currencies={d.currencies} />
      </header>

      <div className="g4">
        <Stat label="Volume Today" icon="◈" value={compactMoney(d.volumeToday.value, d.currency)} change={today.text} trend={today.trend} />
        <Stat label="Success Rate" icon="✓" tone="green" value={percent(d.quick.successRate.value)} change={success.text === '—' ? 'This month' : `${success.text} vs last month`} trend={success.trend} />
        <Stat
          label="Held for Review"
          icon="⏸"
          tone="amber"
          value={
            <Link href="/confirmations" className="plain-link">
              {count(d.heldForReview)}
            </Link>
          }
          change={d.heldForReview ? 'Payments waiting for a decision' : 'Nothing waiting'}
          trend={d.heldForReview ? 'dn' : 'flat'}
        />
        <Stat
          label="Owed to You"
          icon="⇄"
          tone="violet mono"
          value={owed ? formatMoney(owed.net, owed.currency) : '—'}
          change={moreOwed.map((o) => formatMoney(o.net, o.currency)).join(' · ') || (owed ? `${owed.count} payout${owed.count === 1 ? '' : 's'} on the way` : 'No payouts pending')}
        />
      </div>

      <div className="g2">
        <VolumeWeekCard days={d.volume7d} currency={d.currency} />
        <Card title="Quick Stats Summary" actions={<span className="card-sub">{monthLabel}</span>}>
          <div className="card-body">
            <div className="qs-grid">
              <QuickStat label="Transactions MTD" value={compactCount(d.quick.transactionsMtd.value)} change={txn.text} trend={txn.trend} />
              <QuickStat
                label="Avg Transaction"
                mono
                colour="var(--amber)"
                value={d.quick.avgTransaction.value === null ? '—' : compactMoney(d.quick.avgTransaction.value, d.currency)}
                change={d.quick.avgTransaction.previous !== null ? `Last month ${compactMoney(d.quick.avgTransaction.previous, d.currency)}` : undefined}
              />
              <QuickStat label="Success Rate" colour="var(--emerald)" value={percent(d.quick.successRate.value)} change={success.text} trend={success.trend} />
              <QuickStat label="Pending Refunds" value={<Link href="/refunds?status=pending" className="plain-link">{count(d.pendingRefunds)}</Link>} />
              <QuickStat label="Active Mandates" value={<Link href="/mandates?status=active" className="plain-link">{count(d.activeMandates)}</Link>} />
              <QuickStat
                label="Last Payout"
                mono
                colour="var(--violet)"
                value={d.lastPayout ? compactMoney(d.lastPayout.net, d.lastPayout.currency) : '—'}
                change={d.lastPayout ? `Paid ${billingDate(d.lastPayout.paidAt)}` : 'None yet'}
              />
            </div>
          </div>
        </Card>
      </div>

      <CountriesCard countries={d.byCountry} monthLabel={monthLabel} />
    </>
  );
}

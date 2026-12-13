'use client';
import Link from 'next/link';
import { useState } from 'react';
import {
  BILLING_CYCLE_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
  formatMoney,
  formatPrice,
  priceAmount,
  type BillableMerchant,
  type Currency,
  type PlanView,
  type SubscriptionList,
  type SubscriptionView,
} from '@payvo/schemas';
import { Button, Card, Toast, Toggle, initials, useToast } from '@payvo/ui';
import { countryTag } from '@/lib/payments-format';
import {
  BILLING_CURRENCIES,
  SUBSCRIPTION_BADGE,
  billingDate,
  planPillClass,
} from '@/lib/billing-format';
import { PlanModal } from './PlanModal';
import { SubscriptionModal } from './SubscriptionModal';

type Editing =
  | { kind: 'plan'; plan: PlanView | null }
  | { kind: 'subscription'; subscription: SubscriptionView | null }
  | null;

export function SubscriptionsView({
  plans,
  list,
  billable,
  editable,
}: {
  plans: PlanView[];
  list: SubscriptionList;
  billable: BillableMerchant[];
  editable: boolean;
}) {
  const [annual, setAnnual] = useState(false);
  const [currency, setCurrency] = useState<Currency>(list.stats.mrr[0]?.currency ?? 'SGD');
  const [editing, setEditing] = useState<Editing>(null);
  const [toast, showToast] = useToast();
  const { stats, data } = list;
  const [mainMrr, ...otherMrr] = stats.mrr;
  const done = (message: string) => {
    setEditing(null);
    showToast(message);
  };

  return (
    <>
      <div className="g4">
        <div className="sc">
          <div className="sc-label">MRR</div>
          <div className="sc-val violet mrr">
            {mainMrr ? formatPrice(mainMrr.amount, mainMrr.currency) : '—'}
          </div>
          {otherMrr.length > 0 && (
            <div className="sc-change">
              + {otherMrr.map((m) => formatPrice(m.amount, m.currency)).join(' · ')}
            </div>
          )}
        </div>
        <div className="sc">
          <div className="sc-label">Active Plans</div>
          <div className="sc-val">{stats.active}</div>
          <div className={`sc-change${stats.pastDue ? ' dn' : ' up'}`}>
            {stats.pastDue
              ? `${stats.pastDue} past due`
              : `↑ ${stats.newThisMonth} new this month`}
          </div>
        </div>
        <div className="sc">
          <div className="sc-label">Churned MTD</div>
          <div className="sc-val red">{stats.churnedThisMonth}</div>
        </div>
        <div className="sc">
          <div className="sc-label">Renewals This Week</div>
          <div className="sc-val">{stats.renewalsThisWeek}</div>
        </div>
      </div>

      <div className="plans-head">
        <h2>Plans</h2>
        <div className="plans-ctrl">
          <span className={annual ? '' : 'on'}>Monthly</span>
          <Toggle checked={annual} onChange={setAnnual} label="Show annual prices" />
          <span className={annual ? 'on' : ''}>Annual</span>
          <select
            aria-label="Price currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value as Currency)}
          >
            {BILLING_CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="plans-grid">
        {plans.map((p) => (
          <PlanTile
            key={p.id}
            plan={p}
            currency={currency}
            annual={annual}
            onEdit={editable ? () => setEditing({ kind: 'plan', plan: p }) : undefined}
          />
        ))}
        {editable && (
          <button
            type="button"
            className="dashed-card"
            onClick={() => setEditing({ kind: 'plan', plan: null })}
          >
            <span className="dashed-plus" aria-hidden>
              +
            </span>
            <span className="dashed-title">Add Custom Plan</span>
            <span className="dashed-sub">Assigned to merchants by admins</span>
          </button>
        )}
      </div>

      <Card
        title="Active Subscriptions"
        actions={
          <>
            <Button size="sm" variant="default" onClick={() => exportCsv(data)}>
              ↓ Export
            </Button>
            {editable && (
              <Button
                size="sm"
                onClick={() => setEditing({ kind: 'subscription', subscription: null })}
              >
                + Add Subscription
              </Button>
            )}
          </>
        }
      >
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Merchant</th>
                <th>Plan</th>
                <th>Amount</th>
                <th>Cycle</th>
                <th>Next Billing</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {data.map((s) => (
                <tr key={s.id}>
                  <td>
                    <div className="m-cell">
                      <div className="m-ava" aria-hidden>
                        {initials(s.merchant.legalName)}
                      </div>
                      <div>
                        <div className="m-nm">{s.merchant.legalName}</div>
                        <div className="m-em">{countryTag(s.merchant.country)}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className={planPillClass(s.plan)}>{s.plan.name}</span>
                  </td>
                  <td className="td-bold mono nowrap">
                    {formatMoney(s.amount, s.currency)}
                    <span className="td-sub">/{s.cycle === 'annual' ? 'yr' : 'mo'}</span>
                  </td>
                  <td>{BILLING_CYCLE_LABELS[s.cycle]}</td>
                  <td className="td-sub">{s.nextBillingAt ? billingDate(s.nextBillingAt) : '—'}</td>
                  <td>
                    <span className={`badge ${SUBSCRIPTION_BADGE[s.status]}`}>
                      {SUBSCRIPTION_STATUS_LABELS[s.status]}
                    </span>
                  </td>
                  <td className="td-actions">
                    <Link
                      className="btn btn-default btn-sm"
                      href={`/subscriptions?tab=invoices&merchant=${s.merchant.id}`}
                    >
                      Invoices{s.openInvoices ? ` (${s.openInvoices})` : ''}
                    </Link>
                    {editable && (
                      <Button
                        size="sm"
                        variant="default"
                        onClick={() => setEditing({ kind: 'subscription', subscription: s })}
                        aria-label={`Edit ${s.merchant.legalName}'s subscription`}
                      >
                        Edit
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {data.length === 0 && (
                <tr>
                  <td colSpan={7} className="tbl-empty">
                    No subscriptions yet. Approving a merchant starts the plan they chose.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {editing?.kind === 'plan' && (
        <PlanModal
          plan={editing.plan}
          onClose={() => setEditing(null)}
          onSaved={(p) => done(editing.plan ? `${p.name} updated` : `${p.name} created`)}
        />
      )}
      {editing?.kind === 'subscription' && (
        <SubscriptionModal
          subscription={editing.subscription}
          plans={plans}
          billable={billable}
          onClose={() => setEditing(null)}
          onSaved={(s) =>
            done(
              editing.subscription
                ? `${s.merchant.legalName}'s subscription updated`
                : `${s.merchant.legalName} subscribed to ${s.plan.name}`,
            )
          }
        />
      )}
      <Toast message={toast} />
    </>
  );
}

function PlanTile({
  plan,
  currency,
  annual,
  onEdit,
}: {
  plan: PlanView;
  currency: Currency;
  annual: boolean;
  onEdit?: () => void;
}) {
  const price = plan.prices[currency];
  return (
    <div className={`plan-tile${plan.active ? '' : ' inactive'}`}>
      <div className="plan-tile-top">
        <span className={planPillClass(plan)}>{plan.name}</span>
        {!plan.active && <span className="badge b-gray">Inactive</span>}
        {plan.active && plan.popular && <span className="badge b-violet">Most popular</span>}
      </div>
      {price ? (
        <div className="plan-tile-price">
          <span className="cur">{currency}</span>
          {priceAmount(annual ? price.annual : price.monthly, currency)}
          <span className="per">{annual ? '/yr' : '/mo'}</span>
        </div>
      ) : (
        <div className="plan-tile-price none">No {currency} price</div>
      )}
      <ul className="plan-tile-feats">
        {plan.features.slice(0, 5).map((f) => (
          <li key={f.text} className={f.included ? '' : 'no'}>
            {f.included ? '✓' : '✕'} {f.text}
          </li>
        ))}
      </ul>
      <div className="plan-tile-foot">
        <span>
          {plan.subscribers} subscriber{plan.subscribers === 1 ? '' : 's'}
          {plan.custom ? ' · custom' : ''}
        </span>
        {onEdit && (
          <Button size="sm" variant="default" onClick={onEdit} aria-label={`Edit ${plan.name} plan`}>
            Edit
          </Button>
        )}
      </div>
    </div>
  );
}

/** Downloads the table as CSV (amounts in major units). */
function exportCsv(rows: SubscriptionView[]) {
  const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [
    ['Merchant', 'Country', 'Plan', 'Currency', 'Amount', 'Cycle', 'Status', 'Start', 'Next billing'],
    ...rows.map((s) => [
      s.merchant.legalName,
      s.merchant.country,
      s.plan.name,
      s.currency,
      priceAmount(s.amount, s.currency).replace(/,/g, ''),
      s.cycle,
      s.status,
      s.startDate.slice(0, 10),
      s.nextBillingAt?.slice(0, 10) ?? '',
    ]),
  ].map((r) => r.map(cell).join(','));
  const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'payvo-subscriptions.csv' });
  a.click();
  URL.revokeObjectURL(url);
}

import {
  BILLING_CYCLE_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
  formatMoney,
  formatPrice,
  type MerchantBilling,
} from '@payvo/schemas';

const date = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

type Invoice = MerchantBilling['invoices'][number];

function InvoiceBadge({ invoice }: { invoice: Invoice }) {
  if (invoice.status === 'paid') return <span className="badge b-green">Paid</span>;
  if (invoice.overdue) return <span className="badge b-red">Overdue</span>;
  return <span className="badge b-amber">Due {date(invoice.dueAt)}</span>;
}

/**
 * The merchant's plan and recent invoices, each linking to its hosted invoice page to pay or
 * view the receipt. Shown on the approved status screen until the dashboard (Phase 9).
 */
export function BillingSummary({ billing }: { billing: MerchantBilling }) {
  const sub = billing.subscription;
  return (
    <section className="billing-box" aria-label="Billing">
      <div className="billing-plan">
        <div>
          <div className="billing-label">Your plan</div>
          <div className="billing-name">
            {sub ? `${sub.plan.name} · ${BILLING_CYCLE_LABELS[sub.cycle]}` : 'Being set up'}
          </div>
        </div>
        {sub && (
          <div className="billing-price">
            <span className="mono">{formatPrice(sub.amount, sub.currency)}</span>
            <span className="billing-per">/{sub.cycle === 'annual' ? 'year' : 'month'}</span>
          </div>
        )}
      </div>
      {sub && (
        <div className="billing-next">
          {sub.status === 'canceled'
            ? 'Subscription canceled'
            : sub.status === 'past_due'
              ? `${SUBSCRIPTION_STATUS_LABELS.past_due}: please pay the overdue invoice`
              : sub.nextBillingAt && `Next invoice ${date(sub.nextBillingAt)}`}
        </div>
      )}
      {billing.invoices.length > 0 && (
        <ul className="billing-invoices">
          {billing.invoices.map((i) => (
            <li key={i.id}>
              <a href={i.url} target="_blank" rel="noopener noreferrer">
                <span className="mono">{i.number}</span>
                <span className="mono billing-amt">{formatMoney(i.amount, i.currency)}</span>
                <InvoiceBadge invoice={i} />
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

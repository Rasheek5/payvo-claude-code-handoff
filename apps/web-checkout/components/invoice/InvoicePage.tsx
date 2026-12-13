import {
  COUNTRY_NAMES,
  INVOICE_PAID_VIA_LABELS,
  formatAmount,
  formatMoney,
  type PublicInvoiceView,
} from '@payvo/schemas';
import { Sheet } from '../Sheet';
import { PayInvoiceButton } from './PayInvoiceButton';

const DAY_MS = 86_400_000;
const date = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

function Status({ invoice }: { invoice: PublicInvoiceView }) {
  if (invoice.status === 'paid')
    return <span className="inv-status inv-paid">Paid {invoice.paidAt && date(invoice.paidAt)}</span>;
  if (invoice.status === 'void') return <span className="inv-status inv-void">Cancelled</span>;
  if (invoice.overdue) return <span className="inv-status inv-overdue">Overdue</span>;
  return <span className="inv-status inv-open">Due {date(invoice.dueAt)}</span>;
}

/**
 * Hosted invoice page. Not in the prototypes: it reuses the checkout sheet so paying an invoice
 * feels like any Payvo checkout. "Pay now" opens a hosted checkout session for the invoice.
 */
export function InvoicePage({ invoice }: { invoice: PublicInvoiceView }) {
  const total = formatMoney(invoice.amount, invoice.currency);
  // Periods end where the next starts; show the last day covered.
  const lastDay = new Date(new Date(invoice.periodEnd).getTime() - DAY_MS).toISOString();
  return (
    <Sheet label="Invoice">
      <header className="co-header">
        <div className="co-merchant-row">
          <div className="co-merchant-logo" aria-hidden>
            PV
          </div>
          <div>
            <div className="co-merchant-name">Payvo</div>
            <div className="co-merchant-url">
              Invoice <span className="mono">{invoice.number}</span>
            </div>
          </div>
          <Status invoice={invoice} />
        </div>
        <div className="co-amount-row">
          <div className="co-currency">{invoice.currency}</div>
          <div className="co-amount" data-testid="invoice-amount">
            {formatAmount(invoice.amount, invoice.currency)}
          </div>
        </div>
        <div className="co-order">{invoice.description}</div>
      </header>

      <div className="co-body">
        <h1 className="sr-only">Invoice {invoice.number}</h1>
        <div className="result-card">
          <Row k="Billed to" v={invoice.billedTo.legalName} />
          <Row k="Country" v={COUNTRY_NAMES[invoice.billedTo.country]} />
          <Row k="Service period" v={`${date(invoice.periodStart)} – ${date(lastDay)}`} />
          <Row k="Invoice date" v={date(invoice.issuedAt)} />
          {invoice.status === 'paid' ? (
            <Row
              k="Paid"
              v={`${invoice.paidAt ? date(invoice.paidAt) : ''}${invoice.paidVia ? ` · ${INVOICE_PAID_VIA_LABELS[invoice.paidVia]}` : ''}`}
            />
          ) : (
            <Row k="Due date" v={date(invoice.dueAt)} />
          )}
          <Row k="Total" v={total} mono />
        </div>

        {invoice.status === 'void' && (
          <div className="info-strip">This invoice was cancelled. There is nothing to pay.</div>
        )}
        {invoice.bankTransfer && (
          <section className="inv-bank" aria-label="Pay by bank transfer">
            <div className="inv-bank-title">Or pay by bank transfer</div>
            <p className="inv-bank-text">{invoice.bankTransfer}</p>
            <p className="inv-bank-ref">
              Use <span className="mono">{invoice.number}</span> as the payment reference.
            </p>
          </section>
        )}
      </div>

      <footer className="co-footer">
        {invoice.status === 'open' &&
          (invoice.payOnline ? (
            <PayInvoiceButton invoiceId={invoice.id} label={`Pay ${total}`} />
          ) : (
            <p className="inv-offline">
              Online payment is not available for this invoice right now
              {invoice.bankTransfer ? '; please pay by bank transfer.' : '. Please contact billing@payvo.io.'}
            </p>
          ))}
        <div className="footer-security">
          <span className="footer-lock">🔒</span>Questions? billing@payvo.io · Powered by Payvo
        </div>
      </footer>
    </Sheet>
  );
}

function Row({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="result-row">
      <span className="rk">{k}</span>
      <span className={`rv${mono ? ' mono' : ''}`}>{v}</span>
    </div>
  );
}

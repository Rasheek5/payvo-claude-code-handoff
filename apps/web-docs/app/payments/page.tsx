import type { Metadata } from 'next';
import Link from 'next/link';
import { PAYMENT_STATUSES } from '@payvo/schemas';
import { CodeSamples } from '@/components/Code';
import { Md } from '@/components/Md';
import { H2, Note, Page } from '@/components/Page';
import { exampleMandate } from '@/lib/examples';
import { samples } from '@/lib/samples';

export const metadata: Metadata = { title: 'Direct payments' };

const STATUS_NOTES: Record<(typeof PAYMENT_STATUSES)[number], string> = {
  created: 'Stored, not yet sent anywhere.',
  in_review: 'Held by a risk rule until someone on your team or Payvo reviews it.',
  pending: 'Sent to a processor; waiting for the customer or their bank.',
  processing: 'The customer acted; the processor is confirming.',
  succeeded: 'Final. The money is captured.',
  failed: 'Final. `failure.code` says why.',
  canceled: 'Final. The processor cancelled it.',
};

export default function PaymentsGuide() {
  return (
    <Page path="/payments" title="Direct payments" lead="Create payments from your server without a checkout page. Today this is for charging eGIRO and NACH mandates, where the customer has already agreed to be charged.">
      <Note kind="warn">
        <strong>Taking a payment from a customer who is present?</strong> Use <Link href="/checkout">hosted checkout</Link>. It shows them the
        card form, QR code or bank page each method needs. The API does not yet return those details for you to build your own page.
      </Note>

      <H2 id="charge-mandate">Charge a mandate</H2>
      <p>
        Once a <Link href="/mandates">mandate</Link> is <code>active</code>, charge it any time for up to its <code>maxAmount</code>:
      </p>
      <CodeSamples
        samples={samples({
          method: 'POST',
          path: '/v1/payments',
          idempotent: true,
          body: { amount: 2900, currency: 'SGD', country: 'SG', method: 'egiro', mandateId: exampleMandate.id, reference: 'sub-77-2027-01' },
        })}
      />
      <p>
        The payment starts <code>pending</code> while the bank collects. You get <code>payment.succeeded</code> or <code>payment.failed</code>{' '}
        when it does, usually within a few business days.
      </p>

      <H2 id="statuses">Payment statuses</H2>
      <table className="tbl">
        <tbody>
          {PAYMENT_STATUSES.map((s) => (
            <tr key={s}>
              <td>
                <span className="f-name">{s}</span>
              </td>
              <td>
                <Md text={STATUS_NOTES[s]} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Statuses only move forward. Listen for <Link href="/reference/events#payment">payment events</Link> rather than polling.
      </p>

      <H2 id="routing">Routing and fallback</H2>
      <p>
        Payvo picks the processor for each payment from your routing rules for its country, method and currency. If that processor is down, the
        next one is tried before the payment fails. <code>processor</code> on the payment says which one handled it.
      </p>
    </Page>
  );
}

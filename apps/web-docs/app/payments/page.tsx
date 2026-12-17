import type { Metadata } from 'next';
import type { ReactNode } from 'react';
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

/** `nextAction` types (PaymentNextAction). */
const NEXT_ACTIONS: [string, ReactNode][] = [
  [
    'stripe_card',
    <>
      Show Stripe&apos;s card fields with <a href="https://docs.stripe.com/js">Stripe.js</a> and <code>publishableKey</code>, then call{' '}
      <code>stripe.confirmCardPayment(clientSecret, …)</code>. Stripe runs 3-D Secure.
    </>,
  ],
  [
    'razorpay',
    <>
      Open <a href="https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/">Razorpay Checkout</a> with{' '}
      <code>key: keyId</code> and <code>order_id: orderId</code>; <code>method</code> and <code>bank</code> say what to pre-select.
    </>,
  ],
  [
    'qr',
    <>
      Show the QR code at <code>imageUrl</code> (or render <code>data</code> yourself). The customer scans it in their banking app.
    </>,
  ],
  [
    'redirect',
    <>
      Send the customer to <code>url</code>, their bank&apos;s page. The bank sends them back to your <code>returnUrl</code>.
    </>,
  ],
  [
    'simulator',
    <>
      Test mode only, Payvo&apos;s test processor. Once your page has done its part, call{' '}
      <Link href="/reference/payments#simulate-payment">Simulate the customer</Link> from your server with <code>succeed</code> or{' '}
      <code>fail</code>.
    </>,
  ],
];

export default function PaymentsGuide() {
  return (
    <Page
      path="/payments"
      title="Direct payments"
      lead="Create payments from your server: to take a payment on a page you build yourself, or to charge an eGIRO or NACH mandate the customer has already agreed to."
    >
      <Note>
        <strong>The quickest way to take a payment</strong> is <Link href="/checkout">hosted checkout</Link>, or the{' '}
        <Link href="/sdks">web and mobile SDKs</Link> that open it in your site or app. Build your own page when you need full control of
        how it looks.
      </Note>

      <H2 id="next-action">Take a payment on your own page</H2>
      <ol>
        <li>Your customer picks a method on your page. Your server creates the payment:</li>
      </ol>
      <CodeSamples
        samples={samples({
          method: 'POST',
          path: '/v1/payments',
          idempotent: true,
          body: { amount: 4590, currency: 'MYR', country: 'MY', method: 'fpx', bank: 'maybank', reference: 'order-1042', returnUrl: 'https://shop.example/orders/1042' },
        })}
      />
      <ol start={2}>
        <li>
          While the payment is <code>pending</code>, its <code>nextAction</code> says what the customer must do. Which one you get depends on
          the processor Payvo routed the payment to, so handle every type you might be routed to:
        </li>
      </ol>
      <table className="tbl">
        <tbody>
          {NEXT_ACTIONS.map(([type, what]) => (
            <tr key={type}>
              <td>
                <span className="f-name">{type}</span>
              </td>
              <td>{what}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ol start={3}>
        <li>
          <strong>Fulfil the order on the <Link href="/reference/events#payment">payment.succeeded</Link> webhook</strong>, not when your
          page thinks it&apos;s done. <Link href="/reference/payments#get-payment">Retrieving the payment</Link> returns <code>nextAction</code>{' '}
          again, so a reloaded page can pick up where it left off.
        </li>
      </ol>
      <Note kind="warn">
        <strong>Card numbers never touch your page&apos;s code or your server:</strong> they are typed into the processor&apos;s own fields
        (Stripe Elements, Razorpay Checkout). Never build your own card input. The API refuses unknown fields, so card numbers can&apos;t be
        sent to Payvo by mistake.
      </Note>
      <p>
        If <code>nextAction</code> is null while the payment is still <code>pending</code>, the processor couldn&apos;t be reached: retrieve
        the payment again shortly.
      </p>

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

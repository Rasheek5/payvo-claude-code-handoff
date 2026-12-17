import type { Metadata } from 'next';
import Link from 'next/link';
import { CHECKOUT_TTL_MINUTES } from '@payvo/schemas';
import { CodeSamples } from '@/components/Code';
import { H2, Note, Page } from '@/components/Page';
import { samples } from '@/lib/samples';

export const metadata: Metadata = { title: 'Hosted checkout' };

export default function CheckoutGuide() {
  return (
    <Page
      path="/checkout"
      title="Hosted checkout"
      lead="A payment page on pay.payvo.io that shows each customer the methods that work where they are: cards, PayNow, UPI, FPX, netbanking. You never handle card numbers, which keeps you out of most of PCI DSS."
    >
      <H2 id="flow">The flow</H2>
      <ol>
        <li>
          Your server <Link href="/reference/checkout-sessions#create-checkout-session">creates a session</Link> with the amount and where to
          send the customer afterwards.
        </li>
        <li>
          You redirect the customer to the session&apos;s <code>url</code>.
        </li>
        <li>They pay. Payvo sends them to your <code>successUrl</code>, or <code>cancelUrl</code> if they give up.</li>
        <li>
          Payvo sends <code>checkout.session.completed</code> and <code>payment.succeeded</code> to your webhook endpoint.{' '}
          <strong>Fulfil the order on the webhook</strong>, not on the redirect.
        </li>
      </ol>

      <H2 id="create">Create a session</H2>
      <CodeSamples
        samples={samples({
          method: 'POST',
          path: '/v1/checkout/sessions',
          idempotent: true,
          body: {
            amount: 249900,
            currency: 'INR',
            country: 'IN',
            reference: 'order-1042',
            description: 'Annual plan',
            customerEmail: 'ada@example.com',
            methods: ['upi', 'cards'],
            successUrl: 'https://shop.example/orders/1042/thanks',
            cancelUrl: 'https://shop.example/cart',
            metadata: { orderId: '1042' },
          },
        })}
      />
      <ul>
        <li>
          <code>methods</code> limits what the page offers. Leave it out to offer every method available in the country.
        </li>
        <li>
          A session can be used for {CHECKOUT_TTL_MINUTES.default} minutes by default; set <code>expiresInMinutes</code> from{' '}
          {CHECKOUT_TTL_MINUTES.min} to {CHECKOUT_TTL_MINUTES.max}. When it expires you get <code>checkout.session.expired</code>.
        </li>
        <li>
          A customer can try again on the same page after a decline, several times. Only one payment completes a session; its id is in{' '}
          <code>paymentId</code>.
        </li>
      </ul>

      <H2 id="return">When the customer comes back</H2>
      <p>
        Show a &quot;thanks, we&apos;re confirming your payment&quot; page on your <code>successUrl</code>. If you need the status there,{' '}
        <Link href="/reference/checkout-sessions#get-checkout-session">retrieve the session</Link> from your server; never trust query
        parameters in the URL.
      </p>
      <Note>
        <strong>Some methods confirm later.</strong> Bank transfers can stay <code>processing</code> for a few minutes after the customer
        returns. The webhook tells you when the payment succeeds.
      </Note>
    </Page>
  );
}

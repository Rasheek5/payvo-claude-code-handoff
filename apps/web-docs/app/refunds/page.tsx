import type { Metadata } from 'next';
import Link from 'next/link';
import { CodeSamples } from '@/components/Code';
import { H2, Note, Page } from '@/components/Page';
import { examplePayment } from '@/lib/examples';
import { samples } from '@/lib/samples';

export const metadata: Metadata = { title: 'Refunds' };

export default function RefundsGuide() {
  return (
    <Page path="/refunds" title="Refunds" lead="Refund a succeeded payment in full or in part, from the API or the dashboard. Refunds go to the processor straight away.">
      <H2 id="create">Create a refund</H2>
      <p>
        Leave out <code>amount</code> to refund everything not yet refunded, or give part of it in minor units. You can refund a payment
        several times, up to what was paid.
      </p>
      <CodeSamples
        samples={samples({ method: 'POST', path: '/v1/refunds', idempotent: true, body: { paymentId: examplePayment.id, amount: 1500, reason: 'requested_by_customer' } })}
      />

      <H2 id="lifecycle">What happens next</H2>
      <ol>
        <li>
          The refund is created <code>pending</code> and you get <code>refund.created</code>. The payment&apos;s <code>amountRefunded</code>{' '}
          includes it at once, so two refunds can never exceed the payment.
        </li>
        <li>
          The processor confirms: <code>refund.succeeded</code>. The customer sees the money in a few business days, depending on their bank.
        </li>
        <li>
          Or it fails (<code>refund.failed</code>): the amount is freed and you can refund again.
        </li>
      </ol>
      <Note>
        <strong>Payouts.</strong> Succeeded refunds are deducted from your next <Link href="/reference/events#settlement">settlement</Link>.
      </Note>
    </Page>
  );
}

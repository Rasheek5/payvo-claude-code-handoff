import type { Metadata } from 'next';
import Link from 'next/link';
import { Code, CodeSamples, Json } from '@/components/Code';
import { Note, Page } from '@/components/Page';
import { exampleCheckoutSession, exampleEvent } from '@/lib/examples';
import { RESOURCES } from '@/lib/reference';
import { samples } from '@/lib/samples';
import { DASHBOARD_URL } from '@/lib/site';

export const metadata: Metadata = { title: 'Quickstart' };

const createSession = RESOURCES.find((r) => r.slug === 'checkout-sessions')!.endpoints[0]!;

export default function Quickstart() {
  return (
    <Page path="/quickstart" title="Quickstart" lead="Take a test payment end to end: create a checkout page, pay it with a test card, and receive the webhook.">
      <ol className="steps">
        <li>
          <h3>Create a test key</h3>
          <p>
            In the <a href={`${DASHBOARD_URL}/api-keys`}>dashboard</a>, go to <strong>API Keys</strong> and create a key in <strong>Test</strong> mode.
            Copy the secret: it is shown once. Keep it on your server, never in a browser or app.
          </p>
          <Code lang="bash" title="Terminal" code="export PAYVO_SECRET_KEY=pvsk_test_…" />
        </li>
        <li>
          <h3>Create a checkout session</h3>
          <p>From your server, when the customer clicks Pay:</p>
          <CodeSamples samples={samples(createSession.sample)} />
          <p>
            The response has a <code>url</code>:
          </p>
          <Json value={{ id: exampleCheckoutSession.id, status: exampleCheckoutSession.status, url: exampleCheckoutSession.url }} title="Response (abridged)" />
        </li>
        <li>
          <h3>Send the customer to the page</h3>
          <p>
            Redirect the browser to <code>url</code>. Open it yourself now and pay with card <code>4242 4242 4242 4242</code>, any future expiry
            and any CVC. Other <Link href="/testing">test cards</Link> decline or ask for 3-D Secure.
          </p>
        </li>
        <li>
          <h3>Receive the webhook</h3>
          <p>
            Under <strong>Webhooks</strong> in the dashboard, add a <strong>test-mode</strong> endpoint for <code>checkout.session.completed</code> and{' '}
            <code>payment.succeeded</code>. Payvo then POSTs each event to it, signed:
          </p>
          <Json value={exampleEvent('payment.succeeded')} title="POST /webhooks/payvo" />
          <p>
            <Link href="/webhooks">Verify the signature</Link>, then fulfil the order. Don&apos;t rely on the customer reaching your{' '}
            <code>successUrl</code>: they may close the tab after paying.
          </p>
        </li>
      </ol>
      <Note>
        <strong>Going live.</strong> Once Payvo has approved your business, create a live key and a live webhook endpoint. Nothing else changes.
      </Note>
    </Page>
  );
}

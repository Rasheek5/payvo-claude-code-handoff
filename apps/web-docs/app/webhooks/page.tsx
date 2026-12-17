import type { Metadata } from 'next';
import Link from 'next/link';
import { WEBHOOK_RETRY_SCHEDULE_SECONDS } from '@payvo/schemas';
import { Code, Json } from '@/components/Code';
import { H2, Note, Page } from '@/components/Page';
import { exampleEvent } from '@/lib/examples';
import { HANDLER_NODE, HANDLER_PYTHON, SIGNATURE_TOLERANCE_SECONDS, VERIFY_NODE, VERIFY_PYTHON } from '@/lib/snippets';
import { DASHBOARD_URL } from '@/lib/site';

export const metadata: Metadata = { title: 'Webhooks' };

/** 60 → "1 minute", 86400 → "24 hours". */
const duration = (s: number) => (s < 3600 ? `${s / 60} minute${s === 60 ? '' : 's'}` : `${s / 3600} hour${s === 3600 ? '' : 's'}`);

/** Time from the first attempt to the last retry. */
const totalHours = WEBHOOK_RETRY_SCHEDULE_SECONDS.reduce((a, b) => a + b, 0) / 3600;

export default function WebhooksGuide() {
  return (
    <Page path="/webhooks" title="Webhooks" lead="Payvo tells your server when something happens: a payment succeeds, a refund completes, a payout is paid. Use webhooks, not redirects or polling, to update your orders.">
      <H2 id="endpoints">Add an endpoint</H2>
      <p>
        Under <a href={`${DASHBOARD_URL}/webhooks`}>Webhooks</a> in the dashboard, add your URL (use HTTPS), its mode (test or live) and the{' '}
        <Link href="/reference/events">events</Link> it wants. Copy the signing secret (<code>whsec_…</code>): it is shown once.
      </p>
      <p>Payvo POSTs each event as JSON:</p>
      <Json value={exampleEvent('payment.succeeded')} title="payment.succeeded" />
      <table className="tbl">
        <tbody>
          <tr>
            <td>
              <span className="f-name">Payvo-Signature</span>
            </td>
            <td>
              <code>t=&lt;unix seconds&gt;,v1=&lt;signature&gt;</code>. Proves the request is from Payvo.
            </td>
          </tr>
          <tr>
            <td>
              <span className="f-name">Payvo-Event-Id</span>
            </td>
            <td>The event id, also in the body.</td>
          </tr>
        </tbody>
      </table>

      <H2 id="verify">Verify the signature</H2>
      <p>
        <code>v1</code> is the hex HMAC-SHA256 of <code>&lt;t&gt;.&lt;raw body&gt;</code>, keyed with your endpoint&apos;s whole secret
        (including <code>whsec_</code>). Recompute it over the body <strong>exactly as received</strong>, compare in constant time, and reject{' '}
        <code>t</code> more than {SIGNATURE_TOLERANCE_SECONDS / 60} minutes from now, which stops old requests being replayed.
      </p>
      <Code lang="js" title="verify-payvo.js" code={VERIFY_NODE} />
      <Code lang="python" title="verify_payvo.py" code={VERIFY_PYTHON} />

      <H2 id="handle">Handle events</H2>
      <Code lang="js" title="server.js (Express)" code={HANDLER_NODE} />
      <Code lang="python" title="app.py (Flask)" code={HANDLER_PYTHON} />
      <ul>
        <li>
          <strong>Reply 2xx within 10 seconds.</strong> Do slow work (emails, fulfilment) after replying, e.g. on a queue.
        </li>
        <li>
          <strong>Handle each event once.</strong> Retries and rare duplicates carry the same <code>id</code>. Store the ids you have processed.
        </li>
        <li>
          <strong>Don&apos;t rely on order.</strong> Events can arrive out of order. Check the object&apos;s <code>status</code>, or retrieve it
          from the API, before acting.
        </li>
      </ul>

      <H2 id="retries">Retries</H2>
      <p>
        If your endpoint doesn&apos;t reply 2xx in time, Payvo tries again after {WEBHOOK_RETRY_SCHEDULE_SECONDS.map(duration).join(', ')}:{' '}
        {WEBHOOK_RETRY_SCHEDULE_SECONDS.length + 1} attempts over about {Math.round(totalHours)} hours. After that the delivery is marked failed.
        Every attempt is listed under Webhooks in the dashboard, where you can resend one.
      </p>
      <Note>
        <strong>Testing.</strong> The <Link href="/testing#sandbox">Dev Sandbox</Link> sends any event type to your test endpoint, so you can
        try your handler without making payments.
      </Note>
    </Page>
  );
}

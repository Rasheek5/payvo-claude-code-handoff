import Link from 'next/link';
import { COUNTRY_METHODS, COUNTRY_NAMES, PAYMENT_METHOD_INFO, countrySchema } from '@payvo/schemas';
import { H2, Page } from '@/components/Page';

export default function Overview() {
  return (
    <Page
      path="/"
      title="Payvo developer docs"
      lead="One API for local payment methods across Southeast Asia and India. You integrate once; Payvo routes each payment to the best local processor and falls back to another when one is down."
    >
      <div className="cards">
        <Link className="card" href="/quickstart">
          <strong>Quickstart</strong>
          <span>Take a test payment in about ten minutes.</span>
        </Link>
        <Link className="card" href="/checkout">
          <strong>Hosted checkout</strong>
          <span>A ready payment page with every local method.</span>
        </Link>
        <Link className="card" href="/webhooks">
          <strong>Webhooks</strong>
          <span>Hear when payments succeed, fail or are refunded.</span>
        </Link>
        <Link className="card" href="/reference/payments">
          <strong>API reference</strong>
          <span>Every endpoint, field and error.</span>
        </Link>
      </div>

      <H2 id="how-it-works">How it works</H2>
      <ol>
        <li>
          Your server creates a <strong>checkout session</strong> with your secret key.
        </li>
        <li>You send the customer to its URL. They pay with a method that works where they are.</li>
        <li>
          Payvo sends your server a <strong>webhook</strong> when the payment succeeds. You fulfil the order.
        </li>
        <li>Payvo pays out to your bank daily, net of refunds and processor fees.</li>
      </ol>

      <H2 id="coverage">Countries and methods</H2>
      <table className="tbl">
        <thead>
          <tr>
            <th>Country</th>
            <th>Methods</th>
          </tr>
        </thead>
        <tbody>
          {countrySchema.options.map((c) => (
            <tr key={c}>
              <td>
                {COUNTRY_NAMES[c]} <span className="f-type">{c}</span>
              </td>
              <td>{COUNTRY_METHODS[c].length ? COUNTRY_METHODS[c].map((m) => PAYMENT_METHOD_INFO[m].label).join(', ') : 'Coming soon'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <H2 id="conventions">Conventions</H2>
      <ul>
        <li>
          Amounts are integers in the currency&apos;s <strong>minor unit</strong>: <code>4590</code> is SGD 45.90.
        </li>
        <li>Times are ISO 8601 in UTC. Ids have a prefix that says what they are, e.g. <code>pay_</code>, <code>rf_</code>.</li>
        <li>
          Requests and responses are JSON. Unknown request fields are refused, so typos fail loudly.
        </li>
        <li>
          Machine-readable: the whole API is described in <a href="/openapi.json">openapi.json</a> (OpenAPI 3.1).
        </li>
      </ul>
    </Page>
  );
}

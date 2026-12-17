import type { Metadata } from 'next';
import { MERCHANT_KEY_MAX_IPS, MERCHANT_KEY_RESOURCE_LABELS, MERCHANT_KEY_SCOPES } from '@payvo/schemas';
import { Code, CodeSamples } from '@/components/Code';
import { H2, Note, Page } from '@/components/Page';
import { samples } from '@/lib/samples';
import { DASHBOARD_URL } from '@/lib/site';

export const metadata: Metadata = { title: 'Authentication' };

const resources = Object.entries(MERCHANT_KEY_RESOURCE_LABELS) as [keyof typeof MERCHANT_KEY_RESOURCE_LABELS, string][];

export default function Authentication() {
  return (
    <Page path="/authentication" title="Authentication" lead="Every request carries a secret key. Keys are per mode, can be limited to some actions and some IP addresses, and every create request takes an idempotency key.">
      <H2 id="keys">Secret keys</H2>
      <p>
        Send the key as a bearer token. Create and revoke keys under <a href={`${DASHBOARD_URL}/api-keys`}>API Keys</a> in the dashboard; the
        secret is shown once.
      </p>
      <Code lang="http" title="Header" code="Authorization: Bearer pvsk_test_…" />
      <table className="tbl">
        <tbody>
          <tr>
            <td>
              <span className="f-name">pvsk_test_…</span>
            </td>
            <td>Test mode. Payments go to Payvo&apos;s test processor; no money moves. Available as soon as you sign up.</td>
          </tr>
          <tr>
            <td>
              <span className="f-name">pvsk_live_…</span>
            </td>
            <td>Live mode. Real payments. Works once Payvo has approved your business.</td>
          </tr>
        </tbody>
      </table>
      <p>
        Each mode only sees its own objects: a test key can&apos;t read a live payment. Each key belongs to one of your sub-accounts, and what it
        creates is paid out to that sub-account.
      </p>
      <Note kind="warn">
        <strong>Keep keys on your server.</strong> A secret key can take payments and refunds for your business. Never put one in a web page,
        mobile app or repository. If one leaks, revoke it in the dashboard at once and create another.
      </Note>

      <H2 id="permissions">Permissions</H2>
      <p>
        A key has <strong>full access</strong> by default. Give a key only what its job needs, e.g. read-only for a reporting tool. A call
        outside a key&apos;s permissions fails with <code>403 API_KEY_SCOPE</code>.
      </p>
      <table className="tbl">
        <thead>
          <tr>
            <th>Resource</th>
            <th>Read (GET)</th>
            <th>Write (POST)</th>
          </tr>
        </thead>
        <tbody>
          {resources.map(([resource, label]) => (
            <tr key={resource}>
              <td>{label}</td>
              <td>
                <span className="pill">{MERCHANT_KEY_SCOPES.find((s) => s === `${resource}:read`)}</span>
              </td>
              <td>
                <span className="pill">{MERCHANT_KEY_SCOPES.find((s) => s === `${resource}:write`)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <H2 id="ip-allowlist">Allowed IP addresses</H2>
      <p>
        Lock a key to your servers&apos; addresses: up to {MERCHANT_KEY_MAX_IPS} IPv4 or IPv6 addresses or ranges (e.g.{' '}
        <code>203.0.113.0/24</code>). A request from anywhere else fails with <code>403 IP_NOT_ALLOWED</code> and alerts Payvo's security team. A stolen
        key is then useless outside your network.
      </p>

      <H2 id="idempotency">Idempotency</H2>
      <p>
        Every request that creates something needs an <code>Idempotency-Key</code> header: any unique string up to 255 characters, such as your
        order id plus an attempt number. If a request times out, send it again with <strong>the same key and body</strong>: you get the first
        result instead of a second payment.
      </p>
      <CodeSamples samples={samples({ method: 'POST', path: '/v1/refunds', idempotent: true, body: { paymentId: 'pay_9xKc2Lw8QeR4tY7u' } })} />
      <ul>
        <li>
          The first request returns <code>201</code>. A repeat returns <code>200</code>, the same body, and the header{' '}
          <code>Idempotent-Replayed: true</code>.
        </li>
        <li>
          The same key with a different body fails with <code>422 IDEMPOTENCY_MISMATCH</code>: it is almost always a bug.
        </li>
        <li>Keys are per mode and sub-account. Use a new key for each new operation, including a retry after a declined payment.</li>
      </ul>
    </Page>
  );
}

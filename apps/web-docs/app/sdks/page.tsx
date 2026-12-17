import type { Metadata } from 'next';
import Link from 'next/link';
import { Code } from '@/components/Code';
import { CodeTabs } from '@/components/CodeTabs';
import { H2, Note, Page } from '@/components/Page';
import { highlight } from '@/lib/highlight';
import { SDK_GUIDES } from '@/lib/sdk-snippets';

export const metadata: Metadata = { title: 'Web and mobile SDKs' };

const RESULTS = [
  ['completed', 'Paid.', 'Show a thank-you screen.'],
  ['processing', 'Paid or paying, not confirmed yet: bank transfers, QR, a payment under review.', 'Say you’re confirming it. It may still succeed.'],
  ['canceled', 'The customer left without paying.', 'Back to the cart.'],
  ['expired', 'The session ran out first.', 'Create a new session to try again.'],
  ['failed', 'The SDK couldn’t tell, e.g. no connection. Has an error code.', 'Check the session from your server: the payment may have gone through.'],
] as const;

export default async function SdksGuide() {
  const installs = await Promise.all(
    SDK_GUIDES.map(async (g) => Promise.all(g.install.map(async (i) => ({ label: i.title, code: i.code, html: await highlight(i.code, i.lang) })))),
  );
  return (
    <Page
      path="/sdks"
      title="Web and mobile SDKs"
      lead="Open hosted checkout inside your website or app, and get a callback when the customer is done. SDKs for the web, Android, iOS, React Native and Flutter, all working the same way."
    >
      <H2 id="how">How it works</H2>
      <ol>
        <li>
          Your server <Link href="/checkout#create">creates a checkout session</Link> with your secret key and gives the app only its id (
          <code>cs_…</code>). <strong>Never put an API key in an app or web page.</strong>
        </li>
        <li>The SDK opens Payvo&apos;s checkout: a payment window on the web, a secure screen in apps.</li>
        <li>The customer pays; UPI and bank apps open and return as usual.</li>
        <li>
          The SDK closes checkout, asks Payvo how the session ended, and calls you back once with the result.
        </li>
      </ol>
      <p>
        The result comes from Payvo&apos;s servers, not from the page or the device, so it can&apos;t be faked by tampering with either. Use it
        for your UI; <strong>fulfil orders from the <Link href="/webhooks">webhook</Link></strong> or by retrieving the session from your
        server.
      </p>

      <H2 id="results">Results</H2>
      <table>
        <thead>
          <tr>
            <th>status</th>
            <th>Meaning</th>
            <th>What to show</th>
          </tr>
        </thead>
        <tbody>
          {RESULTS.map(([status, meaning, show]) => (
            <tr key={status}>
              <td>
                <code>{status}</code>
              </td>
              <td>{meaning}</td>
              <td>{show}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        <code>completed</code> and <code>processing</code> carry the <code>paymentId</code>. Error codes for <code>failed</code>:{' '}
        <code>invalid_session_id</code>, <code>invalid_configuration</code>, <code>session_not_found</code>, <code>network_error</code>,{' '}
        <code>unexpected_response</code>, <code>already_open</code>, and on the web <code>popup_blocked</code> and{' '}
        <code>session_unavailable</code>.
      </p>

      {SDK_GUIDES.map((g, i) => (
        <section key={g.id}>
          <H2 id={g.id}>{g.name}</H2>
          <CodeTabs tabs={installs[i]!} />
          <Code code={g.usage.code} lang={g.usage.lang} title={g.usage.title} />
        </section>
      ))}
      <Note>
        <strong>Web:</strong> checkout opens in a payment window, so call <code>open()</code> directly in the click handler. Your page must be
        on the same origin as the session&apos;s <code>successUrl</code> or <code>cancelUrl</code>: that is the only page checkout reports
        back to. If the browser blocks the window, the SDK sends the customer to checkout in the same tab instead (or fails with{' '}
        <code>popup_blocked</code> if you set <code>popupBlocked: &apos;fail&apos;</code>).
      </Note>

      <H2 id="security">Security</H2>
      <ul>
        <li>Apps hold no secrets: only a session id, which is useless to anyone else once paid or expired.</li>
        <li>
          Mobile checkout runs in a locked-down web view: no JavaScript bridge to your app, no file access, no page cache (and on iOS
          a private session that keeps nothing), screenshots blocked on Android, and it can only navigate to secure pages. UPI and bank
          links open their apps.
        </li>
        <li>Card details are entered on Payvo&apos;s page and never touch your app or server.</li>
      </ul>

      <H2 id="development">Development</H2>
      <p>
        Every SDK takes a checkout URL for local development: <code>http://localhost:3003</code>, or <code>http://10.0.2.2:3003</code> from
        the Android emulator. Plain <code>http</code> is accepted only for those hosts. Use a{' '}
        <Link href="/testing">test key</Link> to create sessions; test cards work as on hosted checkout. On the web, serve your test page from
        localhost too: browsers stop public pages from calling local servers.
      </p>
    </Page>
  );
}

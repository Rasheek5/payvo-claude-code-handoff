import type { Metadata } from 'next';
import Link from 'next/link';
import { SANDBOX_TIPS, TEST_CARDS } from '@payvo/schemas';
import { H2, Note, Page } from '@/components/Page';
import { DASHBOARD_URL } from '@/lib/site';

export const metadata: Metadata = { title: 'Testing' };

const spaced = (n: string) => n.replace(/(.{4})/g, '$1 ').trim();

export default function Testing() {
  return (
    <Page path="/testing" title="Testing" lead="Test mode is a full copy of Payvo that never moves money. Build and test everything with a test key, then switch keys to go live.">
      <ul>
        {SANDBOX_TIPS.map((tip) => (
          <li key={tip}>{tip}</li>
        ))}
      </ul>

      <H2 id="cards">Test cards</H2>
      <p>On a test checkout page, use any future expiry date and any CVC. Only these numbers are accepted:</p>
      <table className="tbl">
        <thead>
          <tr>
            <th>Number</th>
            <th>Result</th>
            <th>Failure code</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(TEST_CARDS).map(([number, card]) => (
            <tr key={number}>
              <td>
                <span className="f-name">{spaced(number)}</span>
              </td>
              <td>{card.label}</td>
              <td>{card.outcome.failureCode ? <code>{card.outcome.failureCode}</code> : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Note kind="plain">
        Test card numbers never leave the browser: the test page only sends Payvo the outcome. Real card numbers are refused in test mode.
      </Note>

      <H2 id="other-methods">Other methods</H2>
      <table className="tbl">
        <tbody>
          <tr>
            <td>UPI</td>
            <td>
              Any UPI ID succeeds; one starting with <code>fail</code> (e.g. <code>fail@okbank</code>) is declined with <code>upi_declined</code>.
            </td>
          </tr>
          <tr>
            <td>PayNow</td>
            <td>The QR code is a placeholder: press the button under it to complete the payment.</td>
          </tr>
          <tr>
            <td>Bank pages (FPX, Netbanking)</td>
            <td>The test bank page lets you approve or decline.</td>
          </tr>
          <tr>
            <td>Mandates (eGIRO, NACH)</td>
            <td>The authorisation page lets you choose how the bank responds.</td>
          </tr>
        </tbody>
      </table>

      <H2 id="sandbox">Dev Sandbox</H2>
      <p>
        The <a href={`${DASHBOARD_URL}/sandbox`}>Dev Sandbox</a> in the dashboard creates test checkout pages without code, and sends any{' '}
        <Link href="/reference/events">webhook event</Link> to your test endpoint on demand, so you can test your handler before your
        integration is finished.
      </p>
    </Page>
  );
}

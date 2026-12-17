import type { Metadata } from 'next';
import Link from 'next/link';
import { MANDATE_AUTHORISATION_DAYS, MANDATE_CURRENCY, MANDATE_FREQUENCY_LABELS, MANDATE_MAX_YEARS, COUNTRY_NAMES, MANDATE_COUNTRY } from '@payvo/schemas';
import { CodeSamples } from '@/components/Code';
import { H2, Note, Page } from '@/components/Page';
import { exampleMandate } from '@/lib/examples';
import { RESOURCES } from '@/lib/reference';
import { samples } from '@/lib/samples';

export const metadata: Metadata = { title: 'Mandates (eGIRO, NACH)' };

const createMandate = RESOURCES.find((r) => r.slug === 'mandates')!.endpoints[0]!;
const SCHEMES = [
  { method: 'egiro', name: 'eGIRO' },
  { method: 'nach', name: 'NACH (eMandate)' },
] as const;

export default function MandatesGuide() {
  return (
    <Page path="/mandates" title="Mandates (eGIRO, NACH)" lead="Charge a customer's bank account again and again (subscriptions, instalments, bills) after they approve it once with their bank.">
      <table className="tbl">
        <thead>
          <tr>
            <th>Scheme</th>
            <th>Country</th>
            <th>Currency</th>
          </tr>
        </thead>
        <tbody>
          {SCHEMES.map((s) => (
            <tr key={s.method}>
              <td>
                {s.name} <span className="f-type">{s.method}</span>
              </td>
              <td>{COUNTRY_NAMES[MANDATE_COUNTRY[s.method]]}</td>
              <td>{MANDATE_CURRENCY[s.method]}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <H2 id="create">1. Create the mandate</H2>
      <p>
        Set the largest single charge (<code>maxAmount</code>) and how often you&apos;ll charge (
        {Object.values(MANDATE_FREQUENCY_LABELS).join(', ').toLowerCase()}). The customer and their bank see both.
      </p>
      <CodeSamples samples={samples(createMandate.sample)} />

      <H2 id="authorise">2. The customer authorises it</H2>
      <p>
        Send them to the mandate&apos;s <code>url</code>. They pick their bank and approve. You get <code>mandate.active</code> when the bank
        confirms; if they don&apos;t finish within {MANDATE_AUTHORISATION_DAYS} days, <code>mandate.failed</code>.
      </p>

      <H2 id="charge">3. Charge it</H2>
      <p>
        <Link href="/payments#charge-mandate">Create a payment</Link> with <code>mandateId</code> whenever a charge is due. Each charge can be up
        to <code>maxAmount</code>; there is nothing for the customer to do.
      </p>
      <CodeSamples
        samples={samples({
          method: 'POST',
          path: '/v1/payments',
          idempotent: true,
          body: { amount: 2900, currency: 'SGD', country: 'SG', method: 'egiro', mandateId: exampleMandate.id, reference: 'sub-77-2027-01' },
        })}
      />

      <H2 id="end">Ending a mandate</H2>
      <p>
        <Link href="/reference/mandates#cancel-mandate">Cancel it</Link> when the customer stops their subscription. The customer or their bank
        can also cancel it (<code>mandate.canceled</code>), and it ends on <code>validUntil</code> (<code>mandate.expired</code>), at most{' '}
        {MANDATE_MAX_YEARS} years after it starts.
      </p>
      <Note kind="warn">
        <strong>eGIRO is test mode only for now.</strong> Live NACH mandates run through Razorpay. Live eGIRO opens once a bank processor is
        connected; build and test your eGIRO integration on the test processor today.
      </Note>
    </Page>
  );
}

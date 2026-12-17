import type { Metadata } from 'next';
import { WEBHOOK_EVENT_TYPES } from '@payvo/schemas';
import { Json } from '@/components/Code';
import { Md } from '@/components/Md';
import { H2, Page } from '@/components/Page';
import { EVENT_DESCRIPTIONS, EVENT_GROUPS } from '@/lib/events';
import { exampleEvent } from '@/lib/examples';

export const metadata: Metadata = { title: 'Webhook events' };

const GROUP_TITLES: Record<(typeof EVENT_GROUPS)[number], string> = {
  payment: 'Payments',
  checkout: 'Checkout sessions',
  refund: 'Refunds',
  mandate: 'Mandates',
  settlement: 'Settlements',
};

export default function EventsPage() {
  return (
    <Page
      path="/reference/events"
      title="Webhook events"
      lead={
        <>
          Every event Payvo can send. Each carries the object it is about in <code>data</code>, exactly as the API returns it. See{' '}
          <a href="/webhooks">Webhooks</a> to receive and verify them.
        </>
      }
    >
      <Json value={exampleEvent('payment.succeeded')} title="payment.succeeded" />
      {EVENT_GROUPS.map((group) => (
        <section key={group}>
          <H2 id={group}>{GROUP_TITLES[group]}</H2>
          <table className="tbl">
            <tbody>
              {WEBHOOK_EVENT_TYPES.filter((t) => t.startsWith(`${group}.`)).map((type) => (
                <tr key={type} id={type}>
                  <td>
                    <span className="f-name">{type}</span>
                  </td>
                  <td>
                    <Md text={EVENT_DESCRIPTIONS[type]} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <H2 id="settlement-example">Settlement example</H2>
      <Json value={exampleEvent('settlement.paid')} title="settlement.paid" />
    </Page>
  );
}

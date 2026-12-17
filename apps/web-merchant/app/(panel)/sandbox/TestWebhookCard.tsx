'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { WEBHOOK_EVENT_TYPES, type SandboxWebhookResult, type WebhookEndpointView, type WebhookEventType } from '@payvo/schemas';
import { Button, Card, SelectField } from '@payvo/ui';
import { api } from '@payvo/ui/auth';
import { CodeBlock } from './CodeBlock';

/** Sends one test event to one test-mode endpoint, to check signature handling end to end. */
export function TestWebhookCard({ endpoints }: { endpoints: WebhookEndpointView[] }) {
  const [endpointId, setEndpointId] = useState(endpoints[0]?.id ?? '');
  const [type, setType] = useState<WebhookEventType>('payment.succeeded');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<SandboxWebhookResult | null>(null);

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await api<SandboxWebhookResult>('POST', '/merchant/sandbox/webhooks', { endpointId, type });
    setBusy(false);
    setError(res.ok ? null : res.error.message);
    setSent(res.ok ? res.data : null);
  }

  return (
    <Card title="Send a test webhook" subtitle="Built from your latest test object of that kind, signed like a real event.">
      {endpoints.length === 0 ? (
        <div className="card-body td-sub">
          No test-mode endpoints yet. <Link href="/webhooks">Add one on Webhooks</Link> to receive test events.
        </div>
      ) : (
        <form className="card-body" onSubmit={send} noValidate>
          <div className="field-row">
            <SelectField label="Endpoint" value={endpointId} onChange={(e) => setEndpointId(e.target.value)}>
              {endpoints.map((ep) => (
                <option key={ep.id} value={ep.id}>
                  {ep.url}
                </option>
              ))}
            </SelectField>
            <SelectField label="Event" value={type} onChange={(e) => setType(e.target.value as WebhookEventType)}>
              {WEBHOOK_EVENT_TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </SelectField>
          </div>
          {error && (
            <div className="field-err" role="alert">
              {error}
            </div>
          )}
          <div className="form-end">
            <Button type="submit" loading={busy}>
              Send test event
            </Button>
          </div>
        </form>
      )}
      {sent && (
        <div className="card-body sandbox-result">
          <div className="sandbox-result-head">
            <span className="badge b-green">Queued</span>
            <span className="td-mono">{sent.eventId}</span>
            <Link className="btn btn-default btn-sm" href="/webhooks">
              See delivery
            </Link>
          </div>
          <CodeBlock label="Payload" code={JSON.stringify(sent.payload, null, 2)} />
        </div>
      )}
    </Card>
  );
}

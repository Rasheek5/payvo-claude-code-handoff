'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import {
  CURRENCIES,
  WEBHOOK_EVENT_TYPES,
  type Currency,
  type MerchantAccountOption,
  type SandboxCheckout,
  type SandboxWebhookResult,
  type WebhookEndpointView,
  type WebhookEventType,
} from '@payvo/schemas';
import { api, fieldErrors } from '../auth/api';
import { Button } from '../components/Button';
import { CopyButton } from '../components/CopyButton';
import { SelectField, TextField } from '../components/Field';
import { parseAmount } from '../components/format';
import { Card } from '../components/Page';

/**
 * Dev Sandbox tools, shared by the merchant panel (its own account) and the admin panel (staff
 * acting for a merchant). `endpoint` is the sandbox API base, e.g. /merchant/sandbox.
 */
/** A labelled, copyable code sample. */
export function CodeBlock({ label, code }: { label: string; code: string }) {
  return (
    <div className="code-block">
      <div className="code-block-head">
        <span>{label}</span>
        <CopyButton value={code} />
      </div>
      <pre>{code}</pre>
    </div>
  );
}

const curlOf = ({ request }: SandboxCheckout) =>
  [
    `curl ${request.url} \\`,
    `  -H "Authorization: Bearer pvsk_test_…" \\`,
    `  -H "Idempotency-Key: $(uuidgen)" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '${JSON.stringify(request.body, null, 2)}'`,
  ].join('\n');

/** Creates a test hosted checkout and shows the API call that does the same. */
export function TestCheckoutCard({
  endpoint,
  accounts,
  currency: localCurrency,
}: {
  endpoint: string;
  accounts: MerchantAccountOption[];
  currency: Currency;
}) {
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [amount, setAmount] = useState('45.90');
  const [currency, setCurrency] = useState<Currency>(localCurrency);
  const [reference, setReference] = useState(() => `test-order-${Math.floor(Date.now() / 1000)}`);
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SandboxCheckout | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    const minor = parseAmount(amount, currency);
    if (!minor || !(minor > 0)) return setErrors({ amount: 'Enter an amount above zero' });
    setBusy(true);
    const res = await api<SandboxCheckout>('POST', `${endpoint}/checkout-sessions`, {
      accountId,
      amount: minor,
      currency,
      reference,
      ...(email.trim() ? { customerEmail: email.trim() } : {}),
    });
    setBusy(false);
    if (res.ok) {
      setErrors({});
      setResult(res.data);
    } else {
      setErrors({ ...fieldErrors(res.error), ...(res.error.issues?.length ? {} : { form: res.error.message }) });
    }
  }

  return (
    <Card title="Create a test checkout" subtitle="A hosted checkout in test mode: open it, pick an outcome, and watch the payment and its webhooks.">
      <form className="card-body" onSubmit={create} noValidate>
        <div className="field-row">
          {accounts.length > 1 && (
            <SelectField label="Account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </SelectField>
          )}
          <TextField label="Reference" maxLength={100} value={reference} error={errors.reference} onChange={(e) => setReference(e.target.value)} />
        </div>
        <div className="field-row field-row-phone">
          <SelectField label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </SelectField>
          <TextField label="Amount" inputMode="decimal" value={amount} error={errors.amount} onChange={(e) => setAmount(e.target.value)} />
          <TextField type="email" label="Customer email" placeholder="Optional" value={email} error={errors.customerEmail} onChange={(e) => setEmail(e.target.value)} />
        </div>
        {errors.form && (
          <div className="field-err" role="alert">
            {errors.form}
          </div>
        )}
        <div className="form-end">
          <Button type="submit" loading={busy}>
            Create test checkout
          </Button>
        </div>
      </form>
      {result && (
        <div className="card-body sandbox-result">
          <div className="sandbox-result-head">
            <span className="badge b-amber">Test mode</span>
            <span className="td-mono">{result.session.id}</span>
            <a className="btn btn-primary btn-sm" href={result.session.url} target="_blank" rel="noreferrer">
              Open hosted checkout ↗
            </a>
          </div>
          <CodeBlock label="Request" code={curlOf(result)} />
          <CodeBlock label="Response" code={JSON.stringify(result.session, null, 2)} />
        </div>
      )}
    </Card>
  );
}

/** Sends one test event to one test-mode endpoint, to check signature handling end to end. */
export function TestWebhookCard({
  endpoint,
  endpoints,
  webhooksHref,
}: {
  endpoint: string;
  endpoints: WebhookEndpointView[];
  /** Where endpoints and deliveries are managed. */
  webhooksHref: string;
}) {
  const [endpointId, setEndpointId] = useState(endpoints[0]?.id ?? '');
  const [type, setType] = useState<WebhookEventType>('payment.succeeded');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<SandboxWebhookResult | null>(null);

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await api<SandboxWebhookResult>('POST', `${endpoint}/webhooks`, { endpointId, type });
    setBusy(false);
    setError(res.ok ? null : res.error.message);
    setSent(res.ok ? res.data : null);
  }

  return (
    <Card title="Send a test webhook" subtitle="Built from the latest test object of that kind, signed like a real event.">
      {endpoints.length === 0 ? (
        <div className="card-body td-sub">
          No test-mode endpoints yet. <Link href={webhooksHref}>Add one on Webhooks</Link> to receive test events.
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
            <Link className="btn btn-default btn-sm" href={webhooksHref}>
              See delivery
            </Link>
          </div>
          <CodeBlock label="Payload" code={JSON.stringify(sent.payload, null, 2)} />
        </div>
      )}
    </Card>
  );
}

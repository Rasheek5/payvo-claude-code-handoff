'use client';
import { useState, type FormEvent } from 'react';
import { CURRENCIES, type Currency, type MerchantAccountOption, type SandboxCheckout } from '@payvo/schemas';
import { Button, Card, SelectField, TextField, parseAmount } from '@payvo/ui';
import { api, fieldErrors } from '@payvo/ui/auth';
import { CodeBlock } from './CodeBlock';

const curlOf = ({ request }: SandboxCheckout) =>
  [
    `curl ${request.url} \\`,
    `  -H "Authorization: Bearer pvsk_test_…" \\`,
    `  -H "Idempotency-Key: $(uuidgen)" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '${JSON.stringify(request.body, null, 2)}'`,
  ].join('\n');

/** Creates a test hosted checkout and shows the API call that does the same. */
export function TestCheckoutCard({ accounts, currency: localCurrency }: { accounts: MerchantAccountOption[]; currency: Currency }) {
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
    const res = await api<SandboxCheckout>('POST', '/merchant/sandbox/checkout-sessions', {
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

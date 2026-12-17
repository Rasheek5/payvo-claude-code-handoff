'use client';
import { useState, type FormEvent } from 'react';
import {
  CUSTOMER_LOOKUP_LIMIT,
  formatAmount,
  type Currency,
  type CustomerDataSummary,
  type CustomerErasureResult,
  type RetentionPolicy,
} from '@payvo/schemas';
import { api, fieldErrors } from '../auth/api';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { TextField } from '../components/Field';
import { formatDate } from '../components/format';
import { Card } from '../components/Page';
import type { Audience } from './audience';
import { useApiAction } from './use-api-action';

const COPY = {
  admin: {
    subtitle: 'Requests from customers to see or erase their data (Singapore PDPA, India DPDP). Searches every merchant.',
    scope: 'at every merchant',
  },
  merchant: {
    subtitle: 'Requests from your customers to see or erase their data (Singapore PDPA, India DPDP).',
    scope: 'for your business',
  },
} as const;

const years = (days: number) => (days % 365 === 0 || days >= 730 ? `${Math.round(days / 365)} years` : `${days} days`);

/**
 * Find what Payvo holds about a customer by email, and erase it. Payments stay (financial
 * records), without the customer's email and name. `endpoint`: /admin/privacy or /merchant/privacy.
 */
export function CustomerDataCard({
  audience,
  endpoint,
  retention,
  editable,
}: {
  audience: Audience;
  endpoint: string;
  retention: RetentionPolicy;
  editable: boolean;
}) {
  const copy = COPY[audience];
  const run = useApiAction();
  const [email, setEmail] = useState('');
  const [found, setFound] = useState<CustomerDataSummary | null>(null);
  const [erased, setErased] = useState<CustomerErasureResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function search(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErased(null);
    // A plain call: a lookup changes nothing on screen, so no refresh.
    const res = await api<CustomerDataSummary>('POST', `${endpoint}/customers/lookup`, { email });
    setBusy(false);
    if (res.ok) setFound(res.data);
    else setError(res.error.code === 'VALIDATION_FAILED' ? (fieldErrors(res.error).email ?? res.error.message) : res.error.message);
  }

  const total = found ? found.payments + found.checkoutSessions + found.mandates : 0;

  return (
    <>
      <Card title="Customer data" subtitle={copy.subtitle}>
        <div className="card-body">
          <div className="modal-note">
            Customers&apos; emails and names are removed automatically after{' '}
            <strong>{years(retention.customerDataDays)}</strong>; webhook event logs are deleted after{' '}
            <strong>{years(retention.webhookEventDays)}</strong>. Payment records themselves are kept.
          </div>
          {editable ? (
            <form className="privacy-search" onSubmit={(e) => void search(e)} noValidate>
              <TextField
                label="Customer email"
                type="email"
                placeholder="customer@example.com"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <Button type="submit" variant="default" loading={busy} disabled={!email.trim()}>
                Find data
              </Button>
            </form>
          ) : (
            <div className="td-sub">Only users who can edit settings can look up or erase customer data.</div>
          )}
          {error && <Alert tone="err">{error}</Alert>}
          {erased && (
            <Alert tone="ok">
              Erased: {erased.payments} payment{erased.payments === 1 ? '' : 's'}, {erased.checkoutSessions} checkout
              session{erased.checkoutSessions === 1 ? '' : 's'}, {erased.mandates} mandate{erased.mandates === 1 ? '' : 's'} and{' '}
              {erased.webhookEvents} webhook event{erased.webhookEvents === 1 ? '' : 's'} no longer hold this customer&apos;s details.
            </Alert>
          )}
          {found && !erased && (
            <div className="privacy-result">
              <div className="privacy-counts">
                <span>
                  <strong className="mono">{found.payments}</strong> payments
                </span>
                <span>
                  <strong className="mono">{found.checkoutSessions}</strong> checkout sessions
                </span>
                <span>
                  <strong className="mono">{found.mandates}</strong> mandates
                  {found.openMandates > 0 && ` (${found.openMandates} open)`}
                </span>
              </div>
              {total === 0 ? (
                <div className="td-sub">No data found for {found.email} {copy.scope}.</div>
              ) : (
                <>
                  {found.recentPayments.length > 0 && (
                    <div className="tbl-wrap">
                      <table className="tbl">
                        <thead>
                          <tr>
                            <th>Payment</th>
                            {audience === 'admin' && <th>Merchant</th>}
                            <th>Amount</th>
                            <th>Status</th>
                            <th>Date</th>
                          </tr>
                        </thead>
                        <tbody>
                          {found.recentPayments.map((p) => (
                            <tr key={p.id}>
                              <td className="td-mono">{p.id}</td>
                              {audience === 'admin' && <td>{p.merchant}</td>}
                              <td className="td-mono">{formatAmount(p.amount, p.currency as Currency)}</td>
                              <td>{p.status}</td>
                              <td className="td-mono">{formatDate(p.createdAt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {found.payments > CUSTOMER_LOOKUP_LIMIT && (
                    <div className="td-sub">Showing the latest {CUSTOMER_LOOKUP_LIMIT}.</div>
                  )}
                  {found.openMandates > 0 && (
                    <Alert tone="warn">
                      Cancel this customer&apos;s open mandates before erasing: they need the customer&apos;s details to collect.
                    </Alert>
                  )}
                  <div className="privacy-actions">
                    <Button variant="danger-soft" disabled={found.openMandates > 0} onClick={() => setConfirming(true)}>
                      Erase customer data
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </Card>
      {confirming && found && (
        <ConfirmDialog
          title="Erase this customer’s data?"
          confirmLabel="Erase data"
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            const res = await run<CustomerErasureResult>('POST', `${endpoint}/customers/erase`, { email: found.email });
            if (!res.ok) return res.error.message;
            setErased(res.data);
            setFound(null);
            setEmail('');
          }}
        >
          <strong>{found.email}</strong> will be removed from {total} record{total === 1 ? '' : 's'} {copy.scope}, and from the
          webhook events that copied it. The payments stay, without the customer&apos;s details. This can&apos;t be undone.
        </ConfirmDialog>
      )}
    </>
  );
}

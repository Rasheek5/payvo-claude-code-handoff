'use client';
import Link from 'next/link';
import { useState } from 'react';
import { PAYOUT_ADAPTER_INFO, type Currency, type PaymentMode, type PayoutDefaultInput, type PayoutProviderList } from '@payvo/schemas';
import { Alert, Button, Card, CopyButton, PageHeader, Toast, Toggle, useToast } from '@payvo/ui';
import { providersFor } from '@/lib/money-ops-format';
import { useApiAction } from '@/lib/use-api-action';
import { AddPayoutProviderModal } from './AddPayoutProviderModal';

const MODE_LABEL: Record<PaymentMode, string> = { live: 'Live', test: 'Test' };

/**
 * Providers Finance can send settlements through, and the one preselected per mode and
 * currency. With no default, a currency's payouts are transferred by hand and marked paid.
 */
export function PayoutProvidersView({ list, editable }: { list: PayoutProviderList; editable: boolean }) {
  const run = useApiAction();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, showToast] = useToast();

  // Every mode and currency some active provider can pay, plus any default already set.
  const keys = new Map<string, { mode: PaymentMode; currency: Currency }>();
  for (const p of list.data) if (p.active) for (const currency of p.currencies) keys.set(`${p.mode}|${currency}`, { mode: p.mode, currency });
  for (const d of list.defaults) keys.set(`${d.mode}|${d.currency}`, d);
  const rows = [...keys.values()].sort((a, b) => a.mode.localeCompare(b.mode) || a.currency.localeCompare(b.currency));

  async function act(method: 'PATCH' | 'PUT', path: string, body: object, done: string) {
    setError(null);
    const res = await run(method, path, body);
    if (res.ok) showToast(done);
    else setError(res.error.message);
  }

  return (
    <>
      <PageHeader
        title="Payout providers"
        subtitle="How Payvo sends settlements to merchants. Finance chooses per payout; the default is preselected."
        actions={
          <>
            <Link href="/settlements" className="btn btn-default btn-sm">
              ← Settlements
            </Link>
            {editable && <Button onClick={() => setAdding(true)}>+ Add provider</Button>}
          </>
        }
      />
      {error && <Alert tone="err">{error}</Alert>}
      <Card title="Providers">
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Provider</th>
                <th>Mode</th>
                <th>Currencies</th>
                <th>Credentials</th>
                <th>Webhook URL</th>
                <th>Active</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((p) => (
                <tr key={p.id}>
                  <td className="td-bold">
                    {p.name}
                    <div className="td-sub">{PAYOUT_ADAPTER_INFO[p.adapter].name}</div>
                  </td>
                  <td>
                    <span className={`badge ${p.mode === 'live' ? 'b-green' : 'b-gray'}`}>{MODE_LABEL[p.mode]}</span>
                  </td>
                  <td className="mono">{p.currencies.join(', ')}</td>
                  <td className="mono td-sub">{p.credentialHint ?? '—'}</td>
                  <td className="td-sub">
                    {PAYOUT_ADAPTER_INFO[p.adapter].webhooks ? (
                      <>
                        <CopyButton value={p.webhookUrl} label="Copy" /> {p.hasWebhookSecret ? '' : <span className="badge b-amber">No signing secret</span>}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                    <Toggle
                      checked={p.active}
                      disabled={!editable}
                      label={`${p.name} active`}
                      onChange={(active) => void act('PATCH', `/admin/payout-providers/${p.id}`, { active }, `${p.name} ${active ? 'activated' : 'deactivated'}`)}
                    />
                  </td>
                </tr>
              ))}
              {list.data.length === 0 && (
                <tr>
                  <td colSpan={6} className="tbl-empty">
                    No payout providers yet. Until one is added, Finance transfers each payout by hand and marks it paid.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Defaults">
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Mode</th>
                <th>Currency</th>
                <th>Preselected when paying</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ mode, currency }) => {
                const current = list.defaults.find((d) => d.mode === mode && d.currency === currency)?.provider?.id ?? '';
                return (
                  <tr key={`${mode}|${currency}`}>
                    <td>{MODE_LABEL[mode]}</td>
                    <td className="mono">{currency}</td>
                    <td>
                      <select
                        className="select-sm"
                        aria-label={`Default payout provider for ${MODE_LABEL[mode]} ${currency}`}
                        value={current}
                        disabled={!editable}
                        onChange={(e) => {
                          const body: PayoutDefaultInput = { mode, currency, providerId: e.target.value || null };
                          void act('PUT', '/admin/payout-providers/defaults', body, `${MODE_LABEL[mode]} ${currency} default saved`);
                        }}
                      >
                        <option value="">Manual bank transfer</option>
                        {providersFor(list, mode, currency).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={3} className="tbl-empty">
                    Every currency is paid by manual bank transfer.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      {adding && <AddPayoutProviderModal onClose={() => setAdding(false)} onSaved={(name) => showToast(`${name} added`)} />}
      <Toast message={toast} />
    </>
  );
}

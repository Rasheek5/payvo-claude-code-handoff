import { VENDOR_ADAPTER_INFO, type VendorDetail } from '@payvo/schemas';
import { Card, CopyButton, formatDateTime } from '@payvo/ui';
import { formatLatency, formatPercent, formatUptime } from '@/lib/vendor-format';

export function OverviewTab({ vendor: v }: { vendor: VendorDetail }) {
  return (
    <>
      <div className="g4">
        <Tile
          label="Uptime (30 days)"
          value={formatUptime(v.stats.uptime)}
          sub={`${v.recentChecks.length ? 'From connection tests' : 'No connection tests yet'}`}
        />
        <Tile
          label="Avg response"
          value={formatLatency(v.stats.avgLatencyMs)}
          sub="Successful tests only"
        />
        <Tile
          label="Fee from"
          value={formatPercent(v.stats.lowestPercent)}
          sub={`${v.fees.length} fee${v.fees.length === 1 ? '' : 's'} (method × currency)`}
        />
        <Tile
          label="Active credentials"
          value={String(v.activeCredentials)}
          sub={v.activeCredentials ? 'Ready to route' : 'Needed to activate'}
        />
      </div>
      <Card title="Integration">
        <div className="card-body">
          <dl className="kv">
            <dt>Adapter</dt>
            <dd>{VENDOR_ADAPTER_INFO[v.adapter].name}</dd>
            <dt>API base URL</dt>
            <dd className="mono">{v.baseUrl}</dd>
            <dt>Webhook URL</dt>
            <dd>
              <div className="copy-row">
                <code>{v.webhookUrl}</code>
                <CopyButton value={v.webhookUrl} />
              </div>
              <div className="field-hint">
                Register this in the vendor dashboard, with the webhook signing secret saved on a
                credential.
              </div>
            </dd>
            <dt>Notes</dt>
            <dd>{v.notes ?? <span className="td-sub">—</span>}</dd>
            <dt>Added</dt>
            <dd className="mono">{formatDateTime(v.createdAt)}</dd>
          </dl>
        </div>
      </Card>
    </>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="sc">
      <div className="sc-label">{label}</div>
      <div className="sc-val">{value}</div>
      <div className="sc-sub">{sub}</div>
    </div>
  );
}

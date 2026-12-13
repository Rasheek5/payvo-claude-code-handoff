import type { VendorDetail } from '@payvo/schemas';
import { Card, formatDateTime } from '@payvo/ui';

export function HealthTab({ vendor: v }: { vendor: VendorDetail }) {
  const label = (credentialId: string | null) =>
    v.credentials.find((c) => c.id === credentialId)?.label ?? '—';
  return (
    <Card
      title="Connection tests"
      subtitle="Last 30 days, newest first. Active credentials are also tested automatically every few minutes."
    >
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Time</th>
              <th>Credential</th>
              <th>Result</th>
              <th>HTTP</th>
              <th>Latency</th>
              <th>Detail</th>
            </tr>
          </thead>
          <tbody>
            {v.recentChecks.map((c) => (
              <tr key={c.id}>
                <td className="td-mono">{formatDateTime(c.checkedAt)}</td>
                <td className="td-bold">{label(c.credentialId)}</td>
                <td>
                  <span className={`badge ${c.ok ? 'b-green' : 'b-red'}`}>
                    {c.ok ? 'OK' : 'Failed'}
                  </span>
                </td>
                <td className="td-mono">{c.httpStatus ?? '—'}</td>
                <td className="td-mono">{c.latencyMs === null ? '—' : `${c.latencyMs} ms`}</td>
                <td className="td-sub">{c.error ?? '—'}</td>
              </tr>
            ))}
            {v.recentChecks.length === 0 && (
              <tr>
                <td colSpan={6} className="tbl-empty">
                  No tests yet. Use “Test” on a credential.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

'use client';
import { useState } from 'react';
import { MERCHANT_REPORT_INFO, REPORT_INFO, REPORT_MAX_DAYS, REPORT_MAX_ROWS, REPORT_TYPES, type PaymentMode, type ReportType } from '@payvo/schemas';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { TextField } from '../components/Field';
import { todayIso } from '../components/format';
import { useToast } from '../components/hooks';
import { Card } from '../components/Page';
import { Toast } from '../components/Toast';
import { apiPath, type Audience } from './audience';
import { count } from './insights-format';

const DAY_MS = 86_400_000;
const monthStart = () => `${todayIso().slice(0, 8)}01`;

/** Reads the API's JSON error from a failed download. */
async function errorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string };
    return body.message ?? `Download failed (${res.status})`;
  } catch {
    return `Download failed (${res.status})`;
  }
}

/** The Reports page body (/reports in both panels): CSV downloads for a period; merchants get only their own rows. */
export function ReportsView({ audience }: { audience: Audience }) {
  const info = audience === 'admin' ? REPORT_INFO : MERCHANT_REPORT_INFO;
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(todayIso());
  const [mode, setMode] = useState<PaymentMode>('live');
  const [busy, setBusy] = useState<ReportType | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, showToast] = useToast();

  const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
  const rangeError =
    !from || !to
      ? 'Choose both dates'
      : days < 1
        ? 'The start date must be on or before the end date'
        : days > REPORT_MAX_DAYS
          ? `Choose at most ${REPORT_MAX_DAYS} days`
          : null;

  async function download(type: ReportType) {
    setBusy(type);
    setError(null);
    const q = new URLSearchParams({ from, to, mode });
    let res: Response;
    try {
      res = await fetch(`/api${apiPath(audience, `/reports/${type}`)}?${q}`, { credentials: 'same-origin' });
    } catch {
      setBusy(null);
      return setError('Could not reach Payvo. Check your connection and try again.');
    }
    if (!res.ok) {
      setBusy(null);
      return setError(await errorMessage(res));
    }
    const blob = await res.blob();
    setBusy(null);
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `payvo-${type}.csv`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
    const rows = Number(res.headers.get('x-report-rows') ?? 0);
    showToast(
      res.headers.get('x-report-truncated') === 'true'
        ? `${info[type].title}: first ${count(REPORT_MAX_ROWS)} rows only. Narrow the period for the rest.`
        : `${info[type].title}: ${count(rows)} row${rows === 1 ? '' : 's'} downloaded`,
    );
  }

  return (
    <>
      <Card title="Period">
        <div className="card-body">
          <div className="field-row" style={{ gridTemplateColumns: '1fr 1fr 1fr', marginBottom: 0 }}>
            <TextField label="From" type="date" max={to || undefined} value={from} onChange={(e) => setFrom(e.target.value)} />
            <TextField label="To" type="date" min={from || undefined} max={todayIso()} value={to} onChange={(e) => setTo(e.target.value)} error={rangeError ?? undefined} />
            <div className="field">
              <span className="legend" id="report-mode">
                Data
              </span>
              <div className="seg" role="group" aria-labelledby="report-mode">
                {(['live', 'test'] as const).map((m) => (
                  <button key={m} type="button" className={m === mode ? 'on' : undefined} aria-pressed={m === mode} onClick={() => setMode(m)}>
                    {m === 'live' ? 'Live' : 'Test'}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </Card>
      {error && <Alert tone="err">{error}</Alert>}
      <div className="report-grid">
        {REPORT_TYPES.map((type) => {
          const report = info[type];
          return (
            <div key={type} className="report-card">
              <div className="report-title">
                <span aria-hidden>{report.icon}</span>
                {report.title}
              </div>
              <p className="report-desc">{report.description}</p>
              <div>
                <Button size="sm" variant="default" aria-label={`Download ${report.title} CSV`} disabled={!!rangeError || (busy !== null && busy !== type)} loading={busy === type} onClick={() => void download(type)}>
                  ↓ Download CSV
                </Button>
              </div>
            </div>
          );
        })}
      </div>
      <Toast message={toast} />
    </>
  );
}

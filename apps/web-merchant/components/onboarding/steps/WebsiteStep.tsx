'use client';
import { useState } from 'react';
import { WEBSITE_CHECKS, type WebsiteCheckResult, type WebsiteVerification } from '@payvo/schemas';
import { Button } from '@payvo/ui';
import { InfoBox, Req } from '../labels';

type RowState = 'pending' | 'checking' | WebsiteCheckResult['status'];
const STATUS_TEXT: Record<RowState, string> = {
  pending: 'Not checked',
  checking: 'Checking...',
  pass: '✓ Found',
  fail: '✕ Not found',
  manual: 'Manual review',
};

interface Props {
  initialUrl: string;
  result: WebsiteVerification | null;
  run: (url: string) => Promise<string | null>;
}

export function WebsiteStep({ initialUrl, result, run }: Props) {
  const [url, setUrl] = useState(result?.url ?? initialUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check() {
    setError(null);
    setBusy(true);
    setError(await run(url.trim()));
    setBusy(false);
  }

  const rowState = (id: string): RowState =>
    busy ? 'checking' : (result?.results.find((r) => r.id === id)?.status ?? 'pending');
  const failed = result?.results.filter((r) => r.status === 'fail').length ?? 0;

  return (
    <>
      <section className="section">
        <h2 className="section-title">Your Website</h2>
        <div className="field">
          <label htmlFor="web-url">
            <Req>Website URL</Req>
          </label>
          <div className="inline-row">
            <input
              id="web-url"
              type="url"
              placeholder="https://techstore.sg"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className={error ? 'err' : undefined}
            />
            <Button loading={busy} onClick={check} disabled={!url.trim()}>
              Run checks
            </Button>
          </div>
          {error && (
            <div className="field-err" role="alert">
              {error}
            </div>
          )}
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">Automated Checks</h2>
        <ul className="web-checks" aria-live="polite">
          {WEBSITE_CHECKS.map((c) => {
            const st = rowState(c.id);
            const detail = !busy ? result?.results.find((r) => r.id === c.id)?.detail : undefined;
            return (
              <li key={c.id} className={`web-check ${st}`} data-check={c.id}>
                <div className={`ci-dot ${st}`} />
                <div className="ci-main">
                  <div className="ci-label">{c.label}</div>
                  {detail && <div className="ci-detail">{detail}</div>}
                </div>
                <div className={`ci-status ${st}`}>{STATUS_TEXT[st]}</div>
              </li>
            );
          })}
        </ul>
        {result && !busy && (
          <div className="check-meta">
            Last checked {new Date(result.checkedAt).toLocaleString()}
          </div>
        )}
      </section>

      {result && !busy && (
        <div className="result-box">
          {failed === 0 ? (
            <InfoBox tone="green" icon="✓">
              <strong>All automated checks passed.</strong> Your website meets payment processor
              requirements. Our compliance team confirms your product listings during review.
            </InfoBox>
          ) : (
            <InfoBox tone="amber" icon="⚠">
              <strong>Some checks failed.</strong> Fix the flagged items on your website and re-run
              checks. You may continue but approval may be delayed.
            </InfoBox>
          )}
        </div>
      )}

      <InfoBox tone="blue" icon="ℹ">
        We look for links to these pages on your home page. If your site is built entirely in
        JavaScript, some pages may not be found automatically — our compliance team will check them
        by hand.
      </InfoBox>
    </>
  );
}

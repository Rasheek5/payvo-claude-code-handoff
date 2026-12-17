import type { Metadata } from 'next';
import { MERCHANT_KEY_RATE_LIMIT_PER_MINUTE } from '@payvo/schemas';
import { Json } from '@/components/Code';
import { Md } from '@/components/Md';
import { H2, Note, Page } from '@/components/Page';
import { COMMON_ERRORS, RESOURCES, type ErrorCase } from '@/lib/reference';

export const metadata: Metadata = { title: 'Errors and limits' };

/** Every error any endpoint can return, once each, by status. */
const ALL_ERRORS: ErrorCase[] = [
  ...new Map([...COMMON_ERRORS, ...RESOURCES.flatMap((r) => r.endpoints.flatMap((e) => e.errors))].map((e) => [e.code, e])).values(),
].sort((a, b) => a.status - b.status);

export default function ErrorsGuide() {
  return (
    <Page path="/errors" title="Errors and limits" lead="Errors use HTTP status codes and a JSON body with a stable code. Match on the code; the message is for people and may change.">
      <Json
        title="400 · VALIDATION_FAILED"
        value={{
          code: 'VALIDATION_FAILED',
          message: 'Request validation failed',
          issues: [{ path: 'amount', message: 'Too small: expected number to be >0' }],
        }}
      />

      <H2 id="retrying">What to retry</H2>
      <ul>
        <li>
          <strong>4xx</strong>: fix the request first. Retrying the same request gets the same answer, except <code>429</code>.
        </li>
        <li>
          <strong>429 and 5xx, timeouts, network errors</strong>: retry with backoff and <strong>the same Idempotency-Key</strong>, so the
          retry can never create a second payment.
        </li>
      </ul>

      <H2 id="codes">Error codes</H2>
      <table className="tbl">
        <tbody>
          {ALL_ERRORS.map((e) => (
            <tr key={e.code}>
              <td>
                <span className="status err">{e.status}</span> <span className="f-name">{e.code}</span>
              </td>
              <td>
                <Md text={e.when} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <H2 id="rate-limits">Rate limits</H2>
      <p>
        Each secret key can make {MERCHANT_KEY_RATE_LIMIT_PER_MINUTE.toLocaleString('en')} requests a minute. Over that, requests fail with{' '}
        <code>429 RATE_LIMITED</code> and a <code>Retry-After</code> header saying how many seconds to wait (also in the body as{' '}
        <code>retryAfter</code>).
      </p>
      <Note>
        <strong>Need more?</strong> Contact Payvo support with your expected peak. Prefer webhooks to polling: they cost no requests.
      </Note>
    </Page>
  );
}

import { COMMON_ERRORS, type Endpoint as EndpointSpec } from '@/lib/reference';
import { samples } from '@/lib/samples';
import { CodeSamples, Json } from './Code';
import { RequestFields } from './Fields';
import { Md } from './Md';

export function Verb({ method, path }: { method: string; path: string }) {
  return (
    <span className={`verb ${method.toLowerCase()}`}>
      <b>{method}</b>
      {path}
    </span>
  );
}

/** One endpoint: what it does and takes on the left, a request and response on the right. */
export function Endpoint({ endpoint: e }: { endpoint: EndpointSpec }) {
  return (
    <section className="endpoint" id={e.id}>
      <div>
        <h2>
          <a className="anchor" href={`#${e.id}`}>
            {e.title}
          </a>
        </h2>
        <p>
          <Verb method={e.method} path={e.path} />
        </p>
        <p>
          <Md text={e.description} />
        </p>
        <p>
          Permission: <span className="pill">{e.scope}</span>
          {e.idempotent && (
            <>
              {' '}
              · Needs an <a href="/authentication#idempotency">Idempotency-Key</a> header
            </>
          )}
        </p>

        {e.pathParams && (
          <>
            <h3>Path</h3>
            <table className="tbl">
              <tbody>
                {e.pathParams.map((p) => (
                  <tr key={p.name}>
                    <td>
                      <span className="f-name">{p.name}</span>
                      <span className="f-type">string</span>
                      <span className="f-req">required</span>
                    </td>
                    <td>{p.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        {e.query && (
          <>
            <h3>Query</h3>
            <RequestFields schema={e.query} />
          </>
        )}
        {e.body && (
          <>
            <h3>Body</h3>
            <RequestFields schema={e.body} />
          </>
        )}
        {e.rules && (
          <ul>
            {e.rules.map((r) => (
              <li key={r}>
                <Md text={r} />
              </li>
            ))}
          </ul>
        )}

        <h3>Errors</h3>
        <table className="tbl">
          <tbody>
            {e.errors.map((err) => (
              <tr key={`${err.status}-${err.code}`}>
                <td>
                  <span className="status err">{err.status}</span> <span className="f-name">{err.code}</span>
                </td>
                <td>
                  <Md text={err.when} />
                </td>
              </tr>
            ))}
            <tr>
              <td colSpan={2}>
                Plus the errors any call can return: {COMMON_ERRORS.map((c) => c.code).join(', ')}. See <a href="/errors">Errors and limits</a>.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="col-code">
        <CodeSamples samples={samples(e.sample)} />
        <Json value={e.response.example} title={`Response · ${e.response.status}`} />
      </div>
    </section>
  );
}

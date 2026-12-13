import Link from 'next/link';
import {
  COUNTRY_FLAGS,
  COUNTRY_METHODS,
  COUNTRY_NAMES,
  PAYMENT_METHOD_INFO,
  type VendorDetail,
} from '@payvo/schemas';
import { Card } from '@payvo/ui';

export function CoverageTab({ vendor: v }: { vendor: VendorDetail }) {
  return (
    <div className="g2">
      <Card title="Countries & methods" subtitle="Change these with Edit.">
        <div className="card-body flush">
          {v.countries.map((c) => (
            <div key={c} className="mtr">
              <div className="mtr-info">
                <div className="mtr-flag" aria-hidden>
                  {COUNTRY_FLAGS[c]}
                </div>
                <div className="mtr-name">{COUNTRY_NAMES[c]}</div>
              </div>
              <div className="pill-row">
                {COUNTRY_METHODS[c]
                  .filter((m) => v.methods.includes(m))
                  .map((m) => (
                    <span key={m} className="mpill">
                      {PAYMENT_METHOD_INFO[m].label}
                    </span>
                  ))}
              </div>
            </div>
          ))}
        </div>
      </Card>
      <Card title="Routing" subtitle="Mapper rules that send payments to this vendor.">
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Country</th>
                <th>Method</th>
                <th>Currency</th>
                <th>Role</th>
              </tr>
            </thead>
            <tbody>
              {v.routes.map((r) => (
                <tr key={r.id}>
                  <td>
                    {COUNTRY_FLAGS[r.country]} {COUNTRY_NAMES[r.country]}
                  </td>
                  <td>{PAYMENT_METHOD_INFO[r.method].label}</td>
                  <td className="td-mono">{r.currency}</td>
                  <td>
                    <span className={`mpill${r.as === 'primary' ? '' : ' mpill-gray'}`}>
                      {r.as}
                    </span>
                  </td>
                </tr>
              ))}
              {v.routes.length === 0 && (
                <tr>
                  <td colSpan={4} className="tbl-empty">
                    Not used by any rule.{' '}
                    <Link href="/mapper" className="txt-link">
                      Open Mapper
                    </Link>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

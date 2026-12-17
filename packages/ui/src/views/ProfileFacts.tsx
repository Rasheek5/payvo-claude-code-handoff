import {
  REVIEWED_BUSINESS_LABELS,
  type BankAccount,
  type Director,
  type ReviewedBusiness,
} from '@payvo/schemas';

/**
 * Read-only Business Profile sections: the merchant's Business Profile page and the admin
 * review of a profile change both show them. No hooks, so server pages can render them.
 */

const FIELDS = Object.keys(REVIEWED_BUSINESS_LABELS) as (keyof ReviewedBusiness)[];

/** The reviewed business details; with `compare`, fields that differ from it are highlighted. */
export function BusinessFacts({ business, compare }: { business: Partial<ReviewedBusiness>; compare?: Partial<ReviewedBusiness> }) {
  return (
    <dl className="kv">
      {FIELDS.map((f) => (
        <Fact key={f} label={REVIEWED_BUSINESS_LABELS[f]} value={business[f]} changed={!!compare && (compare[f] ?? '') !== (business[f] ?? '')} />
      ))}
    </dl>
  );
}

function Fact({ label, value, changed }: { label: string; value: string | undefined; changed: boolean }) {
  return (
    <>
      <dt>{label}</dt>
      <dd className={changed ? 'kv-changed' : undefined}>{value || '—'}</dd>
    </>
  );
}

export function DirectorsTable({ directors }: { directors: Director[] }) {
  return (
    <div className="tbl-wrap">
      <table className="tbl">
        <thead>
          <tr>
            <th>Name</th>
            <th>Role</th>
            <th>ID</th>
            <th>Nationality</th>
            <th>Ownership</th>
          </tr>
        </thead>
        <tbody>
          {directors.length === 0 && (
            <tr>
              <td colSpan={5} className="tbl-empty">No directors on file.</td>
            </tr>
          )}
          {directors.map((d) => (
            <tr key={d.id}>
              <td>
                <div className="td-bold">
                  {d.firstName} {d.lastName} {d.primary && <span className="badge b-violet">Primary</span>}
                </div>
                <div className="td-sub">{d.email}</div>
              </td>
              <td>{d.role}</td>
              <td>
                <div>{d.idType}</div>
                <div className="td-sub td-mono">{d.idNumber}</div>
              </td>
              <td>{d.nationality}</td>
              <td className="td-mono">{d.ownership === undefined ? '—' : `${d.ownership}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AccountsTable({ accounts }: { accounts: BankAccount[] }) {
  return (
    <div className="tbl-wrap">
      <table className="tbl">
        <thead>
          <tr>
            <th>Account holder</th>
            <th>Bank</th>
            <th>Account number</th>
            <th>Currency</th>
          </tr>
        </thead>
        <tbody>
          {accounts.length === 0 && (
            <tr>
              <td colSpan={4} className="tbl-empty">No settlement accounts on file.</td>
            </tr>
          )}
          {accounts.map((a) => (
            <tr key={a.id}>
              <td>
                <div className="td-bold">
                  {a.holderName} {a.primary && <span className="badge b-violet">Primary</span>}
                </div>
                {a.label && <div className="td-sub">{a.label}</div>}
              </td>
              <td>
                <div>{a.bankName}</div>
                <div className="td-sub td-mono">{a.swift}</div>
              </td>
              <td className="td-mono">{a.accountNumber}</td>
              <td className="td-mono">{a.currency}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

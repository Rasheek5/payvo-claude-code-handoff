import type { Realm } from '@payvo/schemas';
import { COUNTRY_FLAGS, COUNTRY_NAMES, countrySchema } from '@payvo/schemas';

export const REALM_ENV: Record<Realm, string> = { admin: 'Admin', merchant: 'Merchant' };

export function Logo({ realm }: { realm: Realm }) {
  return (
    <div className="logo">
      <div className="logo-icon" aria-hidden>
        Pv
      </div>
      <div className="logo-name">Payvo</div>
      <div className="logo-env">{REALM_ENV[realm]}</div>
    </div>
  );
}

export function CountryPills() {
  return (
    <ul className="brand-pills" aria-label="Markets">
      {countrySchema.options.map((c) => (
        <li key={c} className="brand-pill">
          <span aria-hidden>{COUNTRY_FLAGS[c]}</span> {COUNTRY_NAMES[c]}
        </li>
      ))}
    </ul>
  );
}

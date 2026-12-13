import { checkPassword, passwordStrength } from '@payvo/schemas';

const COLORS = ['', 'var(--coral)', 'var(--amber)', 'var(--amber)', 'var(--emerald)'];
const LABELS = ['Enter a password', 'Weak', 'Fair', 'Good', 'Strong'];
const RULES = [
  ['length', '12+ characters'],
  ['upper', 'Uppercase (A–Z)'],
  ['number', 'Number (0–9)'],
  ['special', 'Special (!@#...)'],
] as const;

/** Strength bars + label. Rules come from @payvo/schemas (same as the server). */
export function PasswordMeter({ value }: { value: string }) {
  const score = passwordStrength(value);
  return (
    <div className="pw-str" aria-live="polite">
        <div className="pw-bars" aria-hidden>
          {[1, 2, 3, 4].map((n) => (
            <div key={n} style={{ background: n <= score ? COLORS[score] : undefined }} />
          ))}
        </div>
        <div className="pw-str-lbl" style={{ color: score ? COLORS[score] : undefined }}>
          {LABELS[score]}
        </div>
    </div>
  );
}

/** The four password rules as a live checklist. */
export function PasswordRules({ value }: { value: string }) {
  const checks = checkPassword(value);
  return (
      <ul className="pw-rules" aria-label="Password requirements">
        {RULES.map(([k, label]) => (
          <li key={k} className={`pw-rule${checks[k] ? ' pass' : ''}`}>
            {checks[k] ? '✓' : '○'} {label}
          </li>
        ))}
      </ul>
  );
}

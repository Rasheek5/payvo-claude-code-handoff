'use client';

/** On/off switch (prototype `.toggle`), exposed as role="switch" for assistive tech. */
export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Accessible name, e.g. "PayNow in Singapore". */
  label: string;
  disabled?: boolean;
}) {
  return <button type="button" role="switch" className="toggle" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} />;
}

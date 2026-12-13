'use client';
import { useId } from 'react';

export interface CheckboxOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

/** Multi-select as a grid of checkboxes inside a fieldset (styles: .check-grid / .check). */
export function CheckboxGroup<T extends string>({
  legend,
  options,
  value,
  onChange,
  error,
}: {
  legend: string;
  options: CheckboxOption<T>[];
  value: T[];
  onChange: (next: T[]) => void;
  error?: string;
}) {
  const errId = useId();
  const toggle = (v: T) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <fieldset className="field fieldset" aria-describedby={error ? errId : undefined}>
      <legend className="legend">{legend}</legend>
      <div className="check-grid">
        {options.map((o) => (
          <label key={o.value} className="check">
            <input type="checkbox" checked={value.includes(o.value)} onChange={() => toggle(o.value)} />
            <span>
              {o.label}
              {o.hint && <code>{o.hint}</code>}
            </span>
          </label>
        ))}
      </div>
      {error && (
        <div className="field-err" id={errId} role="alert">
          {error}
        </div>
      )}
    </fieldset>
  );
}

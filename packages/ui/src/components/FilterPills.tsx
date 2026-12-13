'use client';

export interface FilterOption<T extends string> {
  value: T | null;
  label: string;
}

/** Pill-style single-select filter (".fbtn" in the prototype). `null` = "All". */
export function FilterPills<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: FilterOption<T>[];
  value: T | null;
  onChange: (v: T | null) => void;
}) {
  return (
    <div role="group" aria-label={label} style={{ display: 'contents' }}>
      {options.map((o) => (
        <button
          key={o.value ?? 'all'}
          type="button"
          className={`fbtn${o.value === value ? ' active' : ''}`}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

import type { CheckoutMethod } from '@payvo/schemas';
import { METHOD_DISPLAY, METHOD_SECTIONS } from '@/lib/methods';

export function MethodSelect({
  methods,
  onPick,
}: {
  methods: CheckoutMethod[];
  onPick: (m: CheckoutMethod) => void;
}) {
  const sections = METHOD_SECTIONS.map((s) => ({
    ...s,
    methods: s.methods.filter((m) => methods.includes(m)),
  })).filter((s) => s.methods.length);
  if (!sections.length) {
    return (
      <div className="co-empty">
        No payment methods are available for this checkout right now. Please try again later or
        contact the store.
      </div>
    );
  }
  return (
    <div className="screen active">
      {sections.map((s, i) => (
        <section key={s.label} aria-label={s.label}>
          <div
            className="method-section-label"
            style={i === 0 ? { marginTop: '0.25rem' } : undefined}
          >
            {s.label}
          </div>
          <div className="method-list">
            {s.methods.map((m) => {
              const d = METHOD_DISPLAY[m];
              return (
                <button key={m} type="button" className="method-row" onClick={() => onPick(m)}>
                  <div className="method-icon" aria-hidden>
                    {d.icon}
                  </div>
                  <div className="method-info">
                    <div className="method-name">{d.name}</div>
                    <div className="method-desc">{d.desc}</div>
                  </div>
                  {d.badge && (
                    <span className={`method-badge ${d.badge.className}`}>{d.badge.label}</span>
                  )}
                  <div className="method-arrow" aria-hidden>
                    ›
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

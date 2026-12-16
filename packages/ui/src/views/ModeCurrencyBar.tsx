import Link from 'next/link';
import type { Currency, PaymentMode } from '@payvo/schemas';

/**
 * Live/Test switch plus the currency shown. Payvo has no FX source, so money figures are always
 * in one currency (owner decision 2026-12-13): the API picks the busiest unless one is chosen.
 */
export function ModeCurrencyBar({
  path,
  params,
  mode,
  currency,
  currencies,
}: {
  path: string;
  params: Record<string, string | undefined>;
  mode: PaymentMode;
  currency?: Currency;
  currencies?: Currency[];
}) {
  const href = (change: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...params, ...change })) if (v) q.set(k, v);
    const s = q.toString();
    return s ? `${path}?${s}` : path;
  };
  return (
    <div className="ph-actions">
      {currency && currencies && currencies.length > 1 && (
        <nav className="seg" aria-label="Currency">
          {currencies.map((c) => (
            <Link
              key={c}
              href={href({ currency: c })}
              className={c === currency ? 'on' : undefined}
              aria-current={c === currency ? 'true' : undefined}
            >
              {c}
            </Link>
          ))}
        </nav>
      )}
      <nav className="seg" aria-label="Mode">
        {(['live', 'test'] as const).map((m) => (
          <Link
            key={m}
            href={href({ mode: m === 'live' ? undefined : m, currency: undefined })}
            className={m === mode ? 'on' : undefined}
            aria-current={m === mode ? 'true' : undefined}
          >
            {m === 'live' ? 'Live' : 'Test'}
          </Link>
        ))}
      </nav>
    </div>
  );
}

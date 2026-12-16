import type { CSSProperties, ReactNode } from 'react';
import { COUNTRY_FLAGS, COUNTRY_NAMES, type CountryVolume, type Currency, type DailyVolume } from '@payvo/schemas';
import { Card } from '../components/Page';
import { barHeights, compactMoney, count, type Trend } from './insights-format';

/** Bar and track colours from the prototype, in order. */
export const SERIES_COLOURS = ['var(--violet)', 'var(--blue)', 'var(--emerald)', 'var(--amber)', 'var(--coral)', '#8B5CF6', 'var(--text-4)'];

/** A stat card (.sc): label, figure and an optional change line. `tone` colours the figure, e.g. "green" or "violet mono". */
export function Stat({ label, icon, value, tone, change, trend = 'flat' }: { label: string; icon?: string; value: ReactNode; tone?: string; change?: ReactNode; trend?: Trend }) {
  return (
    <div className="sc">
      <div className="sc-label">
        {label}
        {icon && <span className="sc-icon">{icon}</span>}
      </div>
      <div className={tone ? `sc-val ${tone}` : 'sc-val'}>{value}</div>
      {change !== undefined && <div className={`sc-change ${trend}`}>{change}</div>}
    </div>
  );
}

/** One cell of the "Quick Stats Summary" grid. */
export function QuickStat({ label, value, colour, mono, change, trend }: { label: string; value: ReactNode; colour?: string; mono?: boolean; change?: ReactNode; trend?: Trend | '' }) {
  const style: CSSProperties | undefined = colour ? { color: colour } : undefined;
  return (
    <div className="qs-item">
      <div className={mono ? 'qs-val mono' : 'qs-val'} style={style}>
        {value}
      </div>
      <div className="qs-label">{label}</div>
      {change !== undefined && <div className={trend ? `qs-change ${trend}` : 'qs-change'}>{change}</div>}
    </div>
  );
}

const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });

/** "Transaction Volume": succeeded volume per day for the last 7 days, today highlighted. */
export function VolumeWeekCard({ days, currency }: { days: DailyVolume[]; currency: Currency }) {
  const heights = barHeights(days.map((v) => v.amount));
  const total = days.reduce((sum, v) => sum + v.amount, 0);
  const last = days.length - 1;
  return (
    <Card title="Transaction Volume" subtitle={`Last 7 days · ${compactMoney(total, currency)} total`}>
      <div className="card-body">
        <div className="chart-area" role="img" aria-label={`Daily ${currency} volume, last 7 days`}>
          {days.map((v, i) => (
            <div key={v.date} className={`bar${i === last ? ' cur' : ''}`} style={{ height: `${heights[i]}%` }} title={`${v.date}: ${compactMoney(v.amount, currency)} · ${count(v.count)} payments`} />
          ))}
        </div>
        <div className="chart-xlabels">
          {days.map((v, i) => (
            <div key={v.date} className={`xl${i === last ? ' cur' : ''}`}>
              {i === last ? 'Today' : weekday(v.date)}
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

/** "Transactions by Country" grid: this month, each country in its local currency. */
export function CountriesCard({ countries, monthLabel }: { countries: CountryVolume[]; monthLabel: string }) {
  return (
    <Card title="Transactions by Country" actions={<span className="card-sub">{monthLabel} · each country in its local currency</span>}>
      <div className="card-body">
        <div className="country-grid">
          {countries.map((c, i) => (
            <div key={c.country}>
              <div className="pbar-meta">
                <span className="pbar-label">
                  {COUNTRY_FLAGS[c.country]} {COUNTRY_NAMES[c.country]}
                </span>
              </div>
              <div className="country-vol">{compactMoney(c.volume, c.currency)}</div>
              <div className="pbar-track">
                <div className="pbar-fill" style={{ width: `${c.sharePct}%`, background: SERIES_COLOURS[i % SERIES_COLOURS.length] }} />
              </div>
              <div className="country-meta">
                {count(c.count)} payments · {Math.round(c.sharePct)}% of total
              </div>
              {c.changePct !== null && (
                <div className={`country-meta ${c.changePct >= 0 ? 'up' : 'dn'}`}>
                  {c.changePct >= 0 ? '↑' : '↓'} {Math.abs(Math.round(c.changePct))}%
                </div>
              )}
            </div>
          ))}
          {countries.length === 0 && <div className="td-sub">No payments this month yet.</div>}
        </div>
      </div>
    </Card>
  );
}

/** "Good morning" etc. for the dashboard greeting. */
export const greeting = (hour: number) => (hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening');

/** "December 2026" (UTC). */
export const currentMonthLabel = () => new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  COUNTRY_FLAGS,
  COUNTRY_NAMES,
  type Country,
  type LiveEvent,
  type LiveFeed,
  type LiveFilter,
  type PaymentMode,
} from '@payvo/schemas';
import { Alert, Button, formatRelative } from '@payvo/ui';
import { api } from '@payvo/ui/auth';
import { compactCount, count, percent } from '@/lib/insights-format';
import { formatMoney } from '@/lib/payments-format';

/** How often the feed asks for newer events while it is visible and not paused. */
const POLL_MS = 5_000;
/** The feed keeps at most this many events on screen. */
const MAX_EVENTS = 500;

const FILTERS: { value: LiveFilter; label: string }[] = [
  { value: 'all', label: 'All Events' },
  { value: 'succeeded', label: '✅ Success' },
  { value: 'pending', label: '⏳ Pending' },
  { value: 'failed', label: '❌ Failed' },
  { value: 'recurring', label: '🔄 Recurring' },
];

const todayIso = () => new Date().toISOString().slice(0, 10);

/**
 * The real-time feed: polls for newer events (pausable), loads older ones on demand. Filters
 * are links so the server renders the first page; this component then keeps it current.
 */
export function LiveFeedView({
  initial,
  mode,
  filter,
  country,
  countries,
}: {
  initial: LiveFeed;
  mode: PaymentMode;
  filter: LiveFilter;
  country: Country | null;
  countries: Country[];
}) {
  const [events, setEvents] = useState(initial.events);
  const [stats, setStats] = useState(initial.stats);
  const [nextBefore, setNextBefore] = useState(initial.nextBefore);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [paused, setPaused] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const newest = useRef(initial.events[0]?.at ?? new Date().toISOString());

  const query = useCallback(
    (extra: Record<string, string>) => {
      const q = new URLSearchParams({ mode, filter, ...extra });
      if (country) q.set('country', country);
      return `/admin/insights/live?${q}`;
    },
    [mode, filter, country],
  );

  useEffect(() => {
    if (paused) return;
    let stopped = false;
    const poll = async () => {
      if (document.hidden) return;
      const res = await api<LiveFeed>('GET', query({ after: newest.current, limit: '100' }));
      if (stopped) return;
      if (!res.ok) return setError(res.error.message);
      setError(null);
      setStats(res.data.stats);
      if (res.data.events.length === 0) return;
      newest.current = res.data.events[0]!.at;
      setFresh(new Set(res.data.events.map((e) => e.key)));
      setEvents((old) => {
        const seen = new Set(res.data.events.map((e) => e.key));
        return [...res.data.events, ...old.filter((e) => !seen.has(e.key))].slice(0, MAX_EVENTS);
      });
    };
    const timer = setInterval(() => void poll(), POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [paused, query]);

  async function loadMore() {
    if (!nextBefore) return;
    setLoadingMore(true);
    const res = await api<LiveFeed>('GET', query({ before: nextBefore }));
    setLoadingMore(false);
    if (!res.ok) return setError(res.error.message);
    setNextBefore(res.data.nextBefore);
    setEvents((old) => {
      const seen = new Set(old.map((e) => e.key));
      return [...old, ...res.data.events.filter((e) => !seen.has(e.key))];
    });
  }

  const href = (f: LiveFilter, c: Country | null) => {
    const q = new URLSearchParams();
    if (mode === 'test') q.set('mode', 'test');
    if (f !== 'all') q.set('filter', f);
    if (c) q.set('country', c);
    return q.size ? `/live?${q}` : '/live';
  };
  const total = stats.succeeded + stats.failed;
  const today = todayIso();

  return (
    <>
      <div className="ph-actions" style={{ justifyContent: 'flex-end', marginTop: '-.5rem', marginBottom: '1rem' }}>
        <span className={`online-dot${paused ? ' paused' : ''}`}>{paused ? 'Feed paused' : 'Live feed active'}</span>
        <Button variant="default" onClick={() => setPaused((p) => !p)}>
          {paused ? 'Resume feed' : 'Pause feed'}
        </Button>
        <a className="btn btn-default" href={`/api/admin/reports/payments?from=${today}&to=${today}&mode=${mode}`} download>
          ↓ Export
        </a>
      </div>

      <div className="g4">
        <div className="sc">
          <div className="sc-label">Events Today</div>
          <div className="sc-val">{compactCount(stats.eventsToday.value)}</div>
          <div className="sc-change flat">{count(stats.eventsToday.previous)} yesterday</div>
        </div>
        <div className="sc">
          <div className="sc-label">Succeeded</div>
          <div className="sc-val green">{compactCount(stats.succeeded)}</div>
          <div className="sc-change up">{percent(total ? (stats.succeeded / total) * 100 : null)} success rate</div>
        </div>
        <div className="sc">
          <div className="sc-label">Failed</div>
          <div className="sc-val red">{compactCount(stats.failed)}</div>
          <div className="sc-change dn">{percent(total ? (stats.failed / total) * 100 : null)} failure rate</div>
        </div>
        <div className="sc">
          <div className="sc-label">Processing Now</div>
          <div className="sc-val amber">{count(stats.processingNow)}</div>
          <div className="sc-change flat">Active right now</div>
        </div>
      </div>

      <div className="filters" role="group" aria-label="Filter events">
        {FILTERS.map((f) => (
          <Link key={f.value} href={href(f.value, country)} className={`fbtn${f.value === filter ? ' active' : ''}`} aria-current={f.value === filter ? 'true' : undefined}>
            {f.label}
          </Link>
        ))}
        <span className="filters-sep" aria-hidden />
        {countries.map((c) => (
          <Link key={c} href={href(filter, c === country ? null : c)} className={`fbtn${c === country ? ' active' : ''}`} aria-current={c === country ? 'true' : undefined}>
            {COUNTRY_FLAGS[c]} {c}
          </Link>
        ))}
      </div>

      {error && <Alert tone="err">{error}</Alert>}
      <div className="act-wrap">
        <div className="act-toolbar">
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-2)' }}>Real-time feed</span>
          <span style={{ fontSize: 12, color: 'var(--text-4)' }}>Showing latest {events.length} events</span>
          {nextBefore && (
            <Button size="sm" variant="default" style={{ marginLeft: 'auto' }} loading={loadingMore} onClick={() => void loadMore()}>
              ↓ Load more
            </Button>
          )}
        </div>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }} aria-live="polite">
          {events.map((e) => (
            <EventRow key={e.key} event={e} fresh={fresh.has(e.key)} />
          ))}
        </ul>
        {events.length === 0 && <div className="act-empty">No events yet. New ones appear here as they happen.</div>}
      </div>
    </>
  );
}

function EventRow({ event: e, fresh }: { event: LiveEvent; fresh: boolean }) {
  const detail = [e.customerEmail && `Customer: ${e.customerEmail}`, e.processor, e.objectId].filter(Boolean).join(' · ');
  return (
    <li className={`act-item${fresh ? ' fresh' : ''}`}>
      <div className="act-dot-col">
        <div className={`act-dot ${e.tone}`} />
      </div>
      <div className="act-body">
        <div className="act-title">
          <span>{e.merchant.legalName}</span> — {e.title}
        </div>
        <div className="act-detail">{detail}</div>
        <div className="act-meta">
          <span className={`ev-pill ev-${e.tone}`}>{e.label}</span>
          <span className="mpill">{e.method}</span>
          <span>
            {COUNTRY_FLAGS[e.country]} {COUNTRY_NAMES[e.country]}
          </span>
        </div>
      </div>
      <div className="act-right">
        <div className="act-amount">
          {e.kind === 'refund' ? '−' : ''}
          {formatMoney(e.amount, e.currency)}
          {e.amountSuffix}
        </div>
        <div className="act-time" title={e.at}>
          {formatRelative(e.at)}
        </div>
      </div>
    </li>
  );
}

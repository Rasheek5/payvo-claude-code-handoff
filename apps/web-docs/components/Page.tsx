import type { ReactNode } from 'react';
import Link from 'next/link';
import { NAV_ITEMS } from '@/lib/nav';

/** A guide page: title, lead, body, and links to the previous and next page in the sidebar. */
export function Page({ path, title, lead, wide, children }: { path: string; title: string; lead?: ReactNode; wide?: boolean; children: ReactNode }) {
  const i = NAV_ITEMS.findIndex((n) => n.href === path);
  const prev = i > 0 ? NAV_ITEMS[i - 1] : undefined;
  const next = i >= 0 ? NAV_ITEMS[i + 1] : undefined;
  return (
    <article className={`d-article${wide ? ' wide' : ''}`}>
      <h1>{title}</h1>
      {lead && <p className="d-lead">{lead}</p>}
      {children}
      {(prev || next) && (
        <nav className="d-pager" aria-label="Pages">
          {prev && (
            <Link href={prev.href}>
              <small>Previous</small>
              {prev.label}
            </Link>
          )}
          {next && (
            <Link href={next.href} className="next">
              <small>Next</small>
              {next.label}
            </Link>
          )}
        </nav>
      )}
    </article>
  );
}

/** A heading people can link to. */
export function H2({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id}>
      <a className="anchor" href={`#${id}`}>
        {children}
      </a>
    </h2>
  );
}

export function Note({ kind = 'info', children }: { kind?: 'info' | 'warn' | 'plain'; children: ReactNode }) {
  return <div className={`note ${kind === 'plain' ? '' : kind}`}>{children}</div>;
}

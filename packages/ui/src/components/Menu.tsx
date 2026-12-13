'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Click-to-open menu. Closes on outside click, Esc, or after an item runs.
 * `trigger` receives the toggle props so callers keep full control of the button's look.
 */
export function Menu({
  trigger,
  placement = 'down',
  header,
  children,
}: {
  trigger: (props: { onClick: () => void; 'aria-expanded': boolean; 'aria-haspopup': 'menu' }) => ReactNode;
  placement?: 'up' | 'down';
  header?: ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} style={{ display: 'contents' }}>
      {trigger({ onClick: () => setOpen((o) => !o), 'aria-expanded': open, 'aria-haspopup': 'menu' })}
      {open && (
        <div className={`menu ${placement}`} role="menu">
          {header && <div className="menu-head">{header}</div>}
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

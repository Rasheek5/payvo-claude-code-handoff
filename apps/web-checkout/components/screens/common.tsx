import { formatCountdown, useSecondsUntil } from '@payvo/ui';
import type { ReactNode } from 'react';

export function BackButton({
  label = '← All payment methods',
  onClick,
}: {
  label?: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="scr-back show" onClick={onClick}>
      {label}
    </button>
  );
}

/** Amber "Expires in m:ss" pill, counting down to the session's expiry. */
export function TimerPill({ prefix, expiresAt }: { prefix: string; expiresAt: string }) {
  const left = useSecondsUntil(Date.parse(expiresAt));
  return (
    <div className="timer-pill" role="timer">
      <div className="timer-dot" />
      {prefix} <span className="mono">{formatCountdown(left)}</span>
    </div>
  );
}

export function ScreenLoading() {
  return (
    <div className="screen-loading" role="status" aria-label="Loading">
      <div className="processing-spinner" />
    </div>
  );
}

export function TestHint({ children }: { children: ReactNode }) {
  return (
    <div className="test-hint" data-testid="test-hint">
      {children}
    </div>
  );
}

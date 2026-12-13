import type { ReactNode } from 'react';

/** "Label *" (required) and "Label (optional)" as in the prototype. */
export const Req = ({ children }: { children: ReactNode }) => (
  <>
    {children} <span className="req">*</span>
  </>
);

export const Opt = ({ children, note = '(optional)' }: { children: ReactNode; note?: string }) => (
  <>
    {children} <span className="opt">{note}</span>
  </>
);

export function InfoBox({
  tone,
  icon,
  children,
}: {
  tone: 'violet' | 'amber' | 'green' | 'blue' | 'red';
  icon: string;
  children: ReactNode;
}) {
  return (
    <div className={`info-box ${tone}`}>
      <span className="info-icon" aria-hidden>
        {icon}
      </span>
      <span className="info-text">{children}</span>
    </div>
  );
}

export function StepHeader({
  index,
  total,
  title,
  children,
}: {
  index: number;
  total: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <header className="scr-head">
      <div className="scr-step-tag">
        Step {index + 1} of {total}
      </div>
      <h1 className="scr-title">{title}</h1>
      <p className="scr-sub">{children}</p>
    </header>
  );
}

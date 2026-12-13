'use client';
import { ONBOARDING_STEPS } from '@payvo/schemas';
import { Button } from '@payvo/ui';
import type { InputStep } from './model';
import type { SaveStatus } from './useAutosave';

const SAVE_LABEL: Record<SaveStatus, string> = {
  saved: 'All changes saved',
  saving: 'Saving...',
  error: 'Not saved — retrying on your next change',
};

export function Topbar({
  merchantName,
  onExit,
  exiting,
}: {
  merchantName: string;
  onExit: () => void;
  exiting: boolean;
}) {
  return (
    <header className="onb-topbar">
      <div className="tb-logo">
        <div className="tb-logo-icon" aria-hidden>
          Pv
        </div>
        <div className="tb-logo-name">Payvo</div>
      </div>
      <div className="tb-sep" />
      <div className="tb-merchant">{merchantName} — Onboarding</div>
      <div className="tb-right">
        <div className="tb-save">
          <div className="tb-save-dot" />
          Progress saved automatically
        </div>
        <button type="button" className="tb-exit" onClick={onExit} disabled={exiting}>
          {exiting ? 'Saving…' : 'Save & Exit'}
        </button>
      </div>
    </header>
  );
}

export type StepMark = 'done' | 'active' | 'error' | '';

export function Sidebar({
  current,
  marks,
  onSelect,
  completed,
}: {
  current: number;
  marks: StepMark[];
  onSelect: (i: number) => void;
  completed: number;
}) {
  const inputSteps = ONBOARDING_STEPS.length - 1;
  const pct = Math.round((completed / inputSteps) * 100);
  const left = inputSteps - completed;
  return (
    <aside className="onb-sidebar" aria-label="Onboarding steps">
      <div className="sb-head">
        <div className="sb-title">Merchant Onboarding</div>
        <div className="sb-sub">
          Complete all {inputSteps} steps to get your account approved and go live.
        </div>
      </div>
      <ol className="step-list">
        {ONBOARDING_STEPS.map((s, i) => (
          <li key={s.id}>
            <button
              type="button"
              className={`step-item ${marks[i]}`}
              onClick={() => onSelect(i)}
              aria-current={i === current ? 'step' : undefined}
            >
              <span className="step-num">{marks[i] === 'done' ? '✓' : i + 1}</span>
              <span className="step-info">
                <span className="step-name">{s.name}</span>
                <span className="step-desc">{s.desc}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      <div className="sb-progress">
        <div className="sb-prog-label">
          <span>Overall progress</span>
          <span>{pct}%</span>
        </div>
        <div
          className="sb-prog-bar"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Overall progress"
        >
          <div className="sb-prog-fill" style={{ width: `${pct}%` }} />
        </div>
        <div className={`sb-prog-note${left === 0 ? ' ready' : ''}`}>
          {left === 0
            ? 'All steps complete — ready to submit!'
            : `${left} step${left === 1 ? '' : 's'} remaining`}
        </div>
      </div>
    </aside>
  );
}

export function ActionBar(props: {
  index: number;
  total: number;
  status: SaveStatus;
  busy: boolean;
  onBack: () => void;
  onNext: () => void;
}) {
  const last = props.index === props.total - 1;
  return (
    <div className="action-bar">
      <div className="action-bar-left">
        {props.index > 0 && (
          <Button variant="default" onClick={props.onBack}>
            ← Back
          </Button>
        )}
        <div className={`save-indicator ${props.status}`} aria-live="polite">
          <div className="save-dot" />
          <span>{SAVE_LABEL[props.status]}</span>
        </div>
      </div>
      <div className="action-bar-right">
        <span className="step-counter">
          Step {props.index + 1} of {props.total}
        </span>
        <Button className="btn-lg" loading={props.busy} onClick={props.onNext}>
          {last ? 'Submit Application →' : 'Save & Continue →'}
        </Button>
      </div>
    </div>
  );
}

export const isInputStep = (id: string): id is InputStep => id !== 'review';

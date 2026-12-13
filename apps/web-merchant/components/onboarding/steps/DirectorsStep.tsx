'use client';
import { useState } from 'react';
import { DIRECTOR_ROLES, ID_TYPES, NATIONALITIES } from '@payvo/schemas';
import { Button, SelectField, TextField } from '@payvo/ui';
import { InfoBox, Req } from '../labels';
import { maskTail, nested, newDirector, type DirectorDraft, type Errors } from '../model';

const MAX_DIRECTORS = 10;
type Draft = { directors: DirectorDraft[] };

export function DirectorsStep({
  draft,
  errors,
  onChange,
  toast,
}: {
  draft: Draft;
  errors: Errors;
  onChange: (d: Draft) => void;
  toast: (m: string) => void;
}) {
  const list = draft.directors;
  // New, empty directors start with the form open (prototype behaviour).
  const [open, setOpen] = useState(
    () => new Set(list.filter((d) => !d.firstName).map((d) => d.id)),
  );
  const toggle = (id: string, force?: boolean) =>
    setOpen((s) => {
      const next = new Set(s);
      if (force ?? !next.has(id)) next.add(id);
      else next.delete(id);
      return next;
    });

  const update = (id: string, patch: Partial<DirectorDraft>) =>
    onChange({ directors: list.map((d) => (d.id === id ? { ...d, ...patch } : d)) });
  const add = () => {
    const d = newDirector(false);
    onChange({ directors: [...list, d] });
    toggle(d.id, true);
    toast(`Director ${list.length + 1} added`);
  };
  const remove = (d: DirectorDraft) => {
    onChange({ directors: list.filter((x) => x.id !== d.id) });
    toast('Director removed');
  };
  const makePrimary = (d: DirectorDraft) => {
    onChange({ directors: list.map((x) => ({ ...x, primary: x.id === d.id })) });
    toast(`${d.firstName || 'Director'} set as primary`);
  };

  return (
    <>
      <InfoBox tone="blue" icon="ℹ">
        A UBO is any individual who ultimately owns or controls{' '}
        <strong>25%+ of the business</strong>. Required for AML/KYC compliance. If no single person
        owns 25%+, add the most senior director.
      </InfoBox>
      {errors.directors && (
        <InfoBox tone="red" icon="⚠">
          {errors.directors}
        </InfoBox>
      )}

      <div>
        {list.map((d, i) => (
          <DirectorCard
            key={d.id}
            index={i}
            director={d}
            errors={nested(errors, `directors.${i}`)}
            open={open.has(d.id)}
            onToggle={(force) => toggle(d.id, force)}
            onChange={(patch) => update(d.id, patch)}
            onRemove={() => remove(d)}
            onPrimary={() => makePrimary(d)}
          />
        ))}
      </div>

      {list.length < MAX_DIRECTORS && (
        <Button variant="default" className="btn-dashed" onClick={add}>
          + Add Another Director / UBO
        </Button>
      )}
    </>
  );
}

interface CardProps {
  index: number;
  director: DirectorDraft;
  errors: Errors;
  open: boolean;
  onToggle: (force?: boolean) => void;
  onChange: (patch: Partial<DirectorDraft>) => void;
  onRemove: () => void;
  onPrimary: () => void;
}

function DirectorCard({
  index,
  director: d,
  errors,
  open,
  onToggle,
  onChange,
  onRemove,
  onPrimary,
}: CardProps) {
  const [collapsed, setCollapsed] = useState(false);
  const hasErrors = Object.keys(errors).length > 0;
  const formOpen = open || hasErrors;
  const name = d.firstName && d.lastName ? `${d.firstName} ${d.lastName}` : `Director ${index + 1}`;
  const initials =
    d.firstName && d.lastName
      ? `${d.firstName[0]}${d.lastName[0]}`.toUpperCase()
      : String(index + 1);
  const meta = d.primary
    ? 'Primary Director / UBO'
    : d.role
      ? `${d.role} / UBO`
      : 'Additional Director / UBO';

  const bind = (
    key:
      | 'firstName'
      | 'lastName'
      | 'dob'
      | 'nationality'
      | 'idType'
      | 'idNumber'
      | 'email'
      | 'role'
      | 'address',
  ) => ({
    value: d[key] ?? '',
    error: errors[key],
    onChange: (e: { target: { value: string } }) => onChange({ [key]: e.target.value }),
  });

  return (
    <div className={`dir-card${d.primary ? ' is-primary-dir' : ''}`}>
      <div className="dir-header">
        <div className="dir-avatar" aria-hidden>
          {initials}
        </div>
        <div className="dir-head-main">
          <div className="dir-name">{name}</div>
          <div className="dir-meta">{meta}</div>
        </div>
        <div className="dir-header-actions">
          {d.primary && <span className="badge b-violet sm">⭐ Primary</span>}
          <button
            type="button"
            className="dir-edit-btn"
            onClick={() => {
              setCollapsed(false);
              onToggle();
            }}
            aria-expanded={formOpen}
          >
            Edit
          </button>
          <button
            type="button"
            className="dir-collapse-btn"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand' : 'Collapse'}
          >
            {collapsed ? '▼' : '▲'}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="dir-body">
          {d.firstName && (
            <div className="dir-summary">
              <Summary label="Full Name" value={name} />
              <Summary label="Role" value={d.role} />
              <Summary
                label="Ownership"
                value={
                  d.ownership !== undefined && d.ownership !== '' ? `${d.ownership}%` : undefined
                }
              />
              <Summary label="Nationality" value={d.nationality} />
              <Summary label="ID Type" value={d.idType} />
              <Summary label="ID Number" value={maskTail(d.idNumber)} />
            </div>
          )}

          {formOpen && (
            <div className="dir-edit-form">
              <div className="dir-form-title">
                ✎ {d.firstName ? 'Edit' : 'Fill in'} Director Details
              </div>
              <div className="field-grid fg-2">
                <TextField
                  label={<Req>First Name</Req>}
                  placeholder="Wei"
                  maxLength={100}
                  {...bind('firstName')}
                />
                <TextField
                  label={<Req>Last Name</Req>}
                  placeholder="Chen"
                  maxLength={100}
                  {...bind('lastName')}
                />
                <TextField type="date" label={<Req>Date of Birth</Req>} {...bind('dob')} />
                <SelectField label={<Req>Nationality</Req>} {...bind('nationality')}>
                  <option value="">Select...</option>
                  {NATIONALITIES.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </SelectField>
                <SelectField label={<Req>ID Type</Req>} {...bind('idType')}>
                  <option value="">Select...</option>
                  {ID_TYPES.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </SelectField>
                <TextField
                  label={<Req>ID Number</Req>}
                  placeholder="S1234567A"
                  inputClassName="mono"
                  maxLength={30}
                  autoComplete="off"
                  {...bind('idNumber')}
                />
                <TextField
                  type="email"
                  label={<Req>Email Address</Req>}
                  placeholder="director@company.com"
                  {...bind('email')}
                />
                <div className="field">
                  <label htmlFor={`own-${d.id}`}>Ownership %</label>
                  <div className="field-wrap">
                    <input
                      id={`own-${d.id}`}
                      type="number"
                      min={0}
                      max={100}
                      step="0.01"
                      placeholder="51"
                      className={['has-icon', errors.ownership && 'err'].filter(Boolean).join(' ')}
                      value={d.ownership ?? ''}
                      onChange={(e) =>
                        onChange({ ownership: e.target.value === '' ? '' : Number(e.target.value) })
                      }
                    />
                    <span className="field-icon" aria-hidden>
                      %
                    </span>
                  </div>
                  {errors.ownership && <div className="field-err">{errors.ownership}</div>}
                </div>
                <SelectField label={<Req>Role / Title</Req>} {...bind('role')}>
                  <option value="">Select...</option>
                  {DIRECTOR_ROLES.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </SelectField>
                <TextField
                  label={<Req>Residential Address</Req>}
                  placeholder="123 Main St, Singapore 238801"
                  maxLength={300}
                  {...bind('address')}
                />
              </div>

              {!d.primary && (
                <div className="dir-actions">
                  <Button variant="default" size="sm" onClick={onPrimary}>
                    ⭐ Set as Primary
                  </Button>
                  <div className="dir-actions-right">
                    <button type="button" className="dir-remove-btn" onClick={onRemove}>
                      Remove
                    </button>
                  </div>
                </div>
              )}
              <div className="dir-actions">
                <div className="dir-actions-right">
                  <Button onClick={() => onToggle(false)} disabled={hasErrors}>
                    Save Director
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const Summary = ({ label, value }: { label: string; value: string | undefined }) => (
  <div className="dir-sum-item">
    <div className="dir-sum-label">{label}</div>
    <div className="dir-sum-val">{value || '—'}</div>
  </div>
);

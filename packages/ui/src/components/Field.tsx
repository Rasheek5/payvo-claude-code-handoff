'use client';
import {
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

interface FieldShellProps {
  label: ReactNode;
  /** Rendered on the label row, right-aligned (e.g. "Forgot password?"). */
  labelAside?: ReactNode;
  hint?: ReactNode;
  error?: string;
  className?: string;
}

function Shell({
  id,
  label,
  labelAside,
  hint,
  error,
  className,
  children,
}: FieldShellProps & { id: string; children: ReactNode }) {
  return (
    <div className={['field', className].filter(Boolean).join(' ')}>
      {labelAside ? (
        <div className="row-between">
          <label htmlFor={id}>{label}</label>
          {labelAside}
        </div>
      ) : (
        <label htmlFor={id}>{label}</label>
      )}
      {children}
      {hint && !error && (
        <div className="field-hint" id={`${id}-hint`}>
          {hint}
        </div>
      )}
      {error && (
        <div className="field-err" id={`${id}-err`} role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

export type TextFieldProps = FieldShellProps &
  InputHTMLAttributes<HTMLInputElement> & { inputClassName?: string };

export function TextField({
  label,
  labelAside,
  hint,
  error,
  className,
  inputClassName,
  id,
  ...input
}: TextFieldProps) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Shell
      id={fid}
      label={label}
      labelAside={labelAside}
      hint={hint}
      error={error}
      className={className}
    >
      <input
        id={fid}
        className={[inputClassName, error && 'err'].filter(Boolean).join(' ') || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fid}-err` : hint ? `${fid}-hint` : undefined}
        {...input}
      />
    </Shell>
  );
}

export function PasswordField({
  label,
  labelAside,
  hint,
  error,
  className,
  id,
  below,
  ...input
}: Omit<TextFieldProps, 'inputClassName'> & { below?: ReactNode }) {
  const auto = useId();
  const fid = id ?? auto;
  const [show, setShow] = useState(false);
  return (
    <Shell
      id={fid}
      label={label}
      labelAside={labelAside}
      hint={hint}
      error={error}
      className={className}
    >
      <div className="field-wrap">
        <input
          id={fid}
          type={show ? 'text' : 'password'}
          className={['has-icon', error && 'err'].filter(Boolean).join(' ')}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${fid}-err` : undefined}
          {...input}
        />
        <button
          type="button"
          className="field-icon"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? 'Hide password' : 'Show password'}
        >
          {show ? '🙈' : '👁'}
        </button>
      </div>
      {below}
    </Shell>
  );
}

export type SelectFieldProps = FieldShellProps &
  SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode };

export function SelectField({
  label,
  hint,
  error,
  className,
  id,
  children,
  ...select
}: SelectFieldProps) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Shell id={fid} label={label} hint={hint} error={error} className={className}>
      <select
        id={fid}
        className={error ? 'err' : undefined}
        aria-invalid={error ? true : undefined}
        {...select}
      >
        {children}
      </select>
    </Shell>
  );
}

export type TextAreaFieldProps = FieldShellProps & TextareaHTMLAttributes<HTMLTextAreaElement>;

export function TextAreaField({
  label,
  hint,
  error,
  className,
  id,
  ...textarea
}: TextAreaFieldProps) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Shell id={fid} label={label} hint={hint} error={error} className={className}>
      <textarea
        id={fid}
        className={error ? 'err' : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fid}-err` : hint ? `${fid}-hint` : undefined}
        {...textarea}
      />
    </Shell>
  );
}

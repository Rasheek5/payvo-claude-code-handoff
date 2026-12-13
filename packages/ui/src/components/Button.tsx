import type { ButtonHTMLAttributes, ReactNode } from 'react';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'default' | 'soft';
  block?: boolean;
  loading?: boolean;
  children: ReactNode;
}

/** Compact button (CLAUDE.md): padding .45rem .875rem, 13px, weight 500. */
export function Button({ variant = 'primary', block, loading, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  const cls = ['btn', `btn-${variant}`, block && 'btn-block', loading && 'loading', className].filter(Boolean).join(' ');
  return (
    <button type={type} className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      <span className="spin" aria-hidden />
      <span className="lbl">{children}</span>
    </button>
  );
}

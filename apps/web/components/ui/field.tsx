'use client';

import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';

export const inputClass =
  'block h-12 w-full rounded-lg border bg-surface px-3 text-base text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2';

export const buttonPrimary =
  'inline-flex h-12 items-center justify-center rounded-lg bg-primary px-5 font-semibold text-white transition hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:opacity-70';

export const buttonSecondary =
  'inline-flex min-h-[44px] items-center justify-center rounded-lg border border-ink-muted/30 px-4 text-sm font-medium text-ink transition hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-60';

interface BaseProps {
  label: string;
  error?: string;
  hint?: ReactNode;
}

/** Campo com rótulo explícito, erro ligado por aria-describedby e aria-invalid (WCAG 2.2 AA). */
export const Field = forwardRef<HTMLInputElement, BaseProps & InputHTMLAttributes<HTMLInputElement>>(function Field(
  { label, error, hint, id, className, ...props },
  ref,
) {
  const auto = useId();
  const inputId = id ?? auto;
  const errId = `${inputId}-erro`;
  const hintId = `${inputId}-dica`;
  const describedBy = [error ? errId : null, hint ? hintId : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className={className}>
      <label htmlFor={inputId} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <input
        ref={ref}
        id={inputId}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className={`${inputClass} ${error ? 'border-danger' : 'border-ink-muted/30'}`}
        {...props}
      />
      {error && (
        <p id={errId} className="mt-1 text-sm text-danger">
          {error}
        </p>
      )}
      {hint && (
        <p id={hintId} className="mt-1 text-sm text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  );
});

export function SelectField({
  label,
  error,
  id,
  className,
  children,
  ...props
}: BaseProps & SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) {
  const auto = useId();
  const selectId = id ?? auto;
  const errId = `${selectId}-erro`;
  return (
    <div className={className}>
      <label htmlFor={selectId} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <select
        id={selectId}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errId : undefined}
        className={`${inputClass} ${error ? 'border-danger' : 'border-ink-muted/30'}`}
        {...props}
      >
        {children}
      </select>
      {error && (
        <p id={errId} className="mt-1 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function Checkbox({ label, error, id, ...props }: { label: ReactNode; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const auto = useId();
  const cbId = id ?? auto;
  const errId = `${cbId}-erro`;
  return (
    <div>
      <div className="flex min-h-[44px] items-start gap-3">
        <input
          id={cbId}
          type="checkbox"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errId : undefined}
          className="mt-1 h-5 w-5 shrink-0 rounded border-ink-muted/40 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          {...props}
        />
        <label htmlFor={cbId} className="text-sm">
          {label}
        </label>
      </div>
      {error && (
        <p id={errId} className="ml-8 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function Alert({ kind, children }: { kind: 'error' | 'success' | 'info'; children: ReactNode }) {
  const styles = {
    error: 'border-danger/30 bg-danger/10 text-danger',
    success: 'border-success/30 bg-success/10 text-success',
    info: 'border-primary/20 bg-primary/5 text-ink',
  }[kind];
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={`rounded-lg border p-3 text-sm ${styles}`}>
      {children}
    </div>
  );
}

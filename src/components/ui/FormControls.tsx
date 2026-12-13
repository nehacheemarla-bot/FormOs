import type { InputHTMLAttributes, SelectHTMLAttributes } from 'react';

const CONTROL_BASE =
  'w-full rounded-[12px] border bg-surface px-3.5 py-2.5 text-sm text-on-surface placeholder:text-muted transition-colors duration-120 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-45';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

/** Labeled input control with accessible invalid and disabled states. */
export function Input({
  label,
  error,
  id,
  className = '',
  ...rest
}: InputProps) {
  const inputEl = (
    <input
      id={id}
      aria-invalid={error ? true : undefined}
      className={`${CONTROL_BASE} ${error ? 'border-error' : 'border-outline focus:border-primary'} ${className}`}
      {...rest}
    />
  );

  if (!label && !error) return inputEl;

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label htmlFor={id} className="text-xs font-semibold text-on-surface-variant">
          {label}
        </label>
      )}
      {inputEl}
      {error && (
        <span className="text-xs text-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
}

/** Labeled select control matching Input styling and keyboard focus tokens. */
export function Select({
  label,
  error,
  id,
  className = '',
  children,
  ...rest
}: SelectProps) {
  const selectEl = (
    <select
      id={id}
      aria-invalid={error ? true : undefined}
      className={`${CONTROL_BASE} ${error ? 'border-error' : 'border-outline focus:border-primary'} ${className}`}
      {...rest}
    >
      {children}
    </select>
  );

  if (!label && !error) return selectEl;

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label htmlFor={id} className="text-xs font-semibold text-on-surface-variant">
          {label}
        </label>
      )}
      {selectEl}
      {error && (
        <span className="text-xs text-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

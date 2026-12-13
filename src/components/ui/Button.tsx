import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-primary text-on-primary border border-transparent hover:opacity-90 active:scale-[0.98]',
  secondary:
    'bg-surface-container text-on-surface border border-outline hover:bg-surface-container-high hover:border-outline',
  ghost:
    'bg-transparent text-on-surface-variant border border-transparent hover:bg-surface-container hover:text-on-surface',
  danger:
    'bg-error/15 text-error border border-error/40 hover:bg-error/25',
  success:
    'bg-success/15 text-success border border-success/40 hover:bg-success/25',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'px-3 py-1.5 text-xs rounded-lg gap-1.5 min-h-[34px]',
  md: 'px-4 py-2.5 text-sm rounded-full gap-2 min-h-[42px]',
  lg: 'px-6 py-3 text-sm rounded-full gap-2 min-h-[46px]',
};

const ICON_SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-8 w-8 rounded-lg',
  md: 'h-10 w-10 rounded-full',
  lg: 'h-12 w-12 rounded-full',
};

const FOCUS_RING =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
}

/** Primary and secondary action button aligned with Stitch surface/lime tokens. */
export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const isDisabled = Boolean(disabled || loading);
  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center font-semibold transition duration-120 ease-out disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING} ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  label: string;
}

/** Accessible icon-only control enforcing a mandatory aria-label. */
export function IconButton({
  variant = 'secondary',
  size = 'md',
  loading = false,
  label,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: IconButtonProps) {
  const isDisabled = Boolean(disabled || loading);
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center transition duration-120 ease-out disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING} ${VARIANT_CLASSES[variant]} ${ICON_SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : children}
    </button>
  );
}

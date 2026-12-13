import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'error';

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'border-outline bg-surface-container text-on-surface-variant',
  primary: 'border-primary/40 bg-primary-container text-on-primary-container',
  success: 'border-success/40 bg-success/10 text-success',
  warning: 'border-warning/40 bg-warning/10 text-warning',
  error: 'border-error/40 bg-error/10 text-error',
};

const DOT_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-muted',
  primary: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  error: 'bg-error',
};

export interface BadgeProps {
  tone?: BadgeTone;
  dot?: boolean;
  pulseDot?: boolean;
  children: ReactNode;
  className?: string;
}

/** Semantic pill badge aligned to FORMOS palette states. */
export function Badge({
  tone = 'neutral',
  dot = false,
  pulseDot = false,
  children,
  className = '',
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide ${TONE_CLASSES[tone]} ${className}`}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 rounded-full ${DOT_CLASSES[tone]} ${pulseDot ? 'animate-pulse' : ''}`}
        />
      )}
      {children}
    </span>
  );
}

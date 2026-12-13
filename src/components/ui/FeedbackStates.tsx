import type { ReactNode } from 'react';
import { AlertTriangle, Inbox } from 'lucide-react';
import { Button } from './Button';

export interface EmptyStateProps {
  title: string;
  description: string;
  icon?: ReactNode;
  action?: ReactNode;
}

/** Honest empty state when real session, record, or preference data does not yet exist. */
export function EmptyState({ title, description, icon, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-[16px] border border-dashed border-outline bg-surface p-5 text-left">
      <div className="flex items-center gap-2 text-sm font-semibold text-on-surface">
        <span className="text-muted" aria-hidden="true">
          {icon ?? <Inbox className="h-4 w-4" />}
        </span>
        <span>{title}</span>
      </div>
      <p className="text-sm text-on-surface-variant">{description}</p>
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

export interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}

/** Visible recoverable error banner/state without masking failures. */
export function ErrorState({
  title = 'Unable to load data',
  message,
  onRetry,
  retryLabel = 'Retry',
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-error/40 bg-error/10 p-4 text-sm text-on-surface"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-error" aria-hidden="true" />
        <div>
          <p className="font-semibold text-error">{title}</p>
          <p className="mt-0.5 text-xs text-on-surface-variant">{message}</p>
        </div>
      </div>
      {onRetry && (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          {retryLabel}
        </Button>
      )}
    </div>
  );
}

export interface SkeletonLoaderProps {
  lines?: number;
  className?: string;
}

/** Subtle loading placeholder adhering to surface-container tokens. */
export function SkeletonLoader({ lines = 3, className = '' }: SkeletonLoaderProps) {
  return (
    <div
      aria-busy="true"
      aria-label="Loading content"
      className={`flex animate-pulse flex-col gap-2.5 ${className}`}
    >
      {Array.from({ length: lines }).map((_, idx) => (
        <div
          key={idx}
          className={`h-4 rounded-md bg-surface-container-high ${
            idx === lines - 1 ? 'w-2/3' : 'w-full'
          }`}
        />
      ))}
    </div>
  );
}

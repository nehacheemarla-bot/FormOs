import type { ReactNode } from 'react';

export interface NavigationItemProps {
  label: string;
  icon: ReactNode;
  active?: boolean;
  badge?: string;
  href?: string;
  onSelect: () => void;
}

/** Accessible sidebar navigation button/link with explicit active state styling. */
export function NavigationItem({
  label,
  icon,
  active = false,
  badge,
  href,
  onSelect,
}: NavigationItemProps) {
  return (
    <a
      href={href ?? '#'}
      aria-current={active ? 'page' : undefined}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
          return;
        }
        event.preventDefault();
        onSelect();
      }}
      className={`flex items-center justify-between gap-3 rounded-[12px] border px-3 py-2.5 text-xs font-semibold transition-colors duration-120 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
        active
          ? 'border-outline bg-surface-container text-primary'
          : 'border-transparent text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
      }`}
    >
      <span className="flex items-center gap-3">
        <span className="shrink-0" aria-hidden="true">
          {icon}
        </span>
        <span>{label}</span>
      </span>
      {badge && (
        <span className="rounded-full bg-surface-container-high px-2 py-0.5 text-[10px] font-semibold text-muted">
          {badge}
        </span>
      )}
    </a>
  );
}

export type StatusTone = 'neutral' | 'success' | 'warning' | 'error' | 'primary';

const STATUS_DOT: Record<StatusTone, string> = {
  neutral: 'bg-muted',
  primary: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  error: 'bg-error',
};

export interface StatusIndicatorProps {
  tone: StatusTone;
  label: string;
  pulse?: boolean;
}

/** Compact inline hardware/connection status indicator dot + label. */
export function StatusIndicator({ tone, label, pulse = false }: StatusIndicatorProps) {
  return (
    <span className="inline-flex items-center gap-2 text-xs font-semibold text-on-surface-variant">
      <span
        aria-hidden="true"
        className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[tone]} ${pulse ? 'animate-pulse' : ''}`}
      />
      <span>{label}</span>
    </span>
  );
}

export interface SectionHeaderProps {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}

/** Consistent section header hierarchy across product panels. */
export function SectionHeader({
  eyebrow,
  title,
  description,
  actions,
}: SectionHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        {eyebrow && (
          <p className="text-xs font-semibold tracking-wide text-primary">{eyebrow}</p>
        )}
        <h2 className="font-headline text-lg font-semibold text-on-surface">{title}</h2>
        {description && (
          <p className="mt-0.5 text-sm text-on-surface-variant">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** FORMOS SVG emblem + lowercase Space Grotesk wordmark from Stitch exports. */
export function BrandLogo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <svg
        width={compact ? 24 : 26}
        height={compact ? 24 : 26}
        viewBox="0 0 28 28"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M6 21C6 13.268 11.268 7 19 7"
          stroke="#C7F950"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M11 21C11 15.477 14.477 12 20 12"
          stroke="#F5F5F5"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <circle cx="20.5" cy="7.5" r="2.2" fill="#C7F950" />
      </svg>
      <span
        className={`font-display tracking-tight text-on-surface ${
          compact ? 'text-lg font-semibold' : 'text-[22px] leading-[28px] font-semibold'
        }`}
      >
        formos.
      </span>
    </span>
  );
}

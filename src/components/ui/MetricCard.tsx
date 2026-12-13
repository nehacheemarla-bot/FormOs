import type { ReactNode } from 'react';
import { Card } from './Card';

export interface MetricCardProps {
  label: string;
  value: string | number;
  sublabel?: string;
  accent?: 'default' | 'primary' | 'success' | 'warning';
  icon?: ReactNode;
}

const VALUE_COLOR: Record<NonNullable<MetricCardProps['accent']>, string> = {
  default: 'text-on-surface',
  primary: 'text-primary',
  success: 'text-success',
  warning: 'text-warning',
};

/** Space Grotesk tabular-nums metric card matching Stitch Overview snapshot tiles. */
export function MetricCard({
  label,
  value,
  sublabel,
  accent = 'default',
  icon,
}: MetricCardProps) {
  return (
    <Card tone="low" padding="md" className="flex flex-col justify-between gap-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-on-surface-variant">{label}</span>
        {icon && <span className="text-on-surface-variant" aria-hidden="true">{icon}</span>}
      </div>
      <div>
        <div
          className={`font-metric text-[28px] leading-[34px] font-semibold tracking-tight tabular-nums ${VALUE_COLOR[accent]}`}
        >
          {value}
        </div>
        {sublabel && <p className="mt-1 text-xs text-muted">{sublabel}</p>}
      </div>
    </Card>
  );
}

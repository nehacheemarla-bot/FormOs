import type { HTMLAttributes } from 'react';

export type CardTone = 'low' | 'default' | 'high' | 'base';

const TONE_CLASSES: Record<CardTone, string> = {
  base: 'bg-surface border border-outline',
  low: 'bg-surface-container-low border border-outline',
  default: 'bg-surface-container border border-outline',
  high: 'bg-surface-container-high border border-outline',
};

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  tone?: CardTone;
  interactive?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const PADDING_CLASSES: Record<NonNullable<CardProps['padding']>, string> = {
  none: '',
  sm: 'p-4',
  md: 'p-6',
  lg: 'p-8',
};

/** Tonal surface card implementing FORMOS 16px/20px radii and subtle 1px structural borders. */
export function Card({
  tone = 'low',
  interactive = false,
  padding = 'md',
  className = '',
  children,
  ...rest
}: CardProps) {
  const interactiveCls = interactive
    ? 'transition-colors duration-120 ease-out hover:border-primary/60'
    : '';
  return (
    <div
      className={`rounded-[20px] ${TONE_CLASSES[tone]} ${PADDING_CLASSES[padding]} ${interactiveCls} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}

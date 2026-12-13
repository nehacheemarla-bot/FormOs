import { ArrowLeft, Construction, Terminal } from 'lucide-react';
import type { RouteMatch } from '../app/router';
import { Badge, Button, Card } from '../components/ui';

export interface UnavailableRoutePageProps {
  route: RouteMatch;
  onNavigate: (path: string) => void;
}

/**
 * Honest placeholder for planned Phase 4C/4D screens and unknown URLs.
 * Never fabricates complete product screens ahead of their phase.
 */
export function UnavailableRoutePage({ route, onNavigate }: UnavailableRoutePageProps) {
  const isUnknown = route.routeId === 'unknown';

  return (
    <Card tone="low" padding="lg" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Badge tone={isUnknown ? 'error' : 'warning'}>
          {isUnknown ? '404 · Unknown Route' : 'Scheduled for Phase 4C / 4D'}
        </Badge>
        <code className="rounded-md border border-outline bg-surface px-2.5 py-1 text-xs text-muted">
          {route.pathname}
        </code>
      </div>

      <div className="flex items-start gap-3">
        <Construction className="mt-1 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
        <div>
          <h1 className="font-headline text-2xl font-semibold text-on-surface">
            {isUnknown
              ? 'Page not found'
              : `${route.title} UI is scheduled for an upcoming Stitch phase`}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-on-surface-variant">
            {isUnknown
              ? `The requested path "${route.pathname}" does not match an active FORMOS route.`
              : `Phase 4B delivers the FORMOS design system, singleton runtime, Overview dashboard, and preserved Technical Diagnostics laboratory. All underlying Phase 0–3F modules for ${route.title} remain active in Diagnostics Lab.`}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-2">
        <Button
          variant="primary"
          onClick={() => onNavigate('/overview')}
          icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
        >
          Back to Overview
        </Button>
        <Button
          variant="secondary"
          onClick={() => onNavigate('/diagnostics')}
          icon={<Terminal className="h-4 w-4" aria-hidden="true" />}
        >
          Open Diagnostics Lab
        </Button>
      </div>
    </Card>
  );
}

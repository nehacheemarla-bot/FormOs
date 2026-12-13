import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, ArrowLeft, Play, RefreshCw } from 'lucide-react';
import type { WorkoutStatus } from '../../types/contracts';
import { Button } from './Button';
import { Card } from './Card';

export interface RouteErrorBoundaryProps {
  routeKey: string;
  workoutStatus?: WorkoutStatus;
  onNavigate: (path: string) => void;
  children: ReactNode;
}

interface RouteErrorBoundaryState {
  error: Error | null;
}

/**
 * Narrowly scoped route error boundary rendered inside AppRuntimeProvider so an unexpected
 * failure in any chart, report, or page cannot unmount camera, voice, or workout state.
 */
export class RouteErrorBoundary extends Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  state: RouteErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): RouteErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (import.meta.env?.DEV) {
      console.error('[RouteErrorBoundary] Isolated view error:', error, info.componentStack);
    }
  }

  componentDidUpdate(prevProps: RouteErrorBoundaryProps): void {
    if (prevProps.routeKey !== this.props.routeKey && this.state.error !== null) {
      this.setState({ error: null });
    }
  }

  private handleRetry = () => {
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) {
      return this.props.children;
    }

    const { workoutStatus, onNavigate } = this.props;
    const hasOngoingWorkout =
      workoutStatus === 'active' || workoutStatus === 'paused' || workoutStatus === 'resting';
    const isDev = Boolean(import.meta.env?.DEV);

    return (
      <div className="mx-auto my-8 max-w-2xl px-4" role="alert">
        <Card tone="low" padding="lg" className="flex flex-col gap-5 border-error/40">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-error" aria-hidden="true" />
            <div>
              <span className="text-xs font-semibold text-error uppercase">
                Isolated screen error
              </span>
              <h1 className="mt-1 font-display text-2xl font-medium text-on-surface">
                This view ran into a rendering issue
              </h1>
              <p className="mt-1.5 text-sm text-on-surface-variant">
                Your shared FORMOS workout runtime, camera connection, voice session, and saved local data remain intact. Retry this screen or navigate back safely.
              </p>
            </div>
          </div>

          {isDev && (
            <div className="rounded-[12px] border border-outline bg-surface p-3 text-xs text-muted">
              <strong className="text-on-surface">Dev summary:</strong> {error.message}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="primary"
              size="sm"
              onClick={this.handleRetry}
              icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Retry View
            </Button>
            {hasOngoingWorkout && (
              <Button
                variant="success"
                size="sm"
                onClick={() => onNavigate(workoutStatus === 'resting' ? '/rest' : '/live')}
                icon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Return to Workout
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onNavigate('/overview')}
              icon={<ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Return to Overview
            </Button>
          </div>
        </Card>
      </div>
    );
  }
}

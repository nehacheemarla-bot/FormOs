import { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Dumbbell,
  FileText,
  History,
  Play,
  TrendingUp,
} from 'lucide-react';
import type { CoachingVerificationOutcome } from '../engines/coachingVerificationTypes';
import { tryGetExerciseDefinition } from '../exercises/exerciseRegistry';
import {
  defaultWorkoutStorage,
  resolveSessionExerciseId,
  type StoredWorkoutSession,
} from '../services/workoutStorage';
import { useAppStore } from '../stores/appStore';
import { TrainerFeedbackPanel } from '../components/fitness/TrainerFeedbackPanel';
import { Badge, Button, Card, EmptyState, type BadgeTone } from '../components/ui';

function getSessionStatusBadge(status: StoredWorkoutSession['status']): {
  label: string;
  tone: BadgeTone;
} {
  switch (status) {
    case 'completed':
      return { label: 'Completed', tone: 'success' };
    case 'incomplete':
      return { label: 'Incomplete', tone: 'warning' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'error' };
  }
}

function getVerificationBadge(outcome: CoachingVerificationOutcome): {
  label: string;
  tone: BadgeTone;
} {
  switch (outcome) {
    case 'improved_consistency':
      return { label: 'Improved consistency', tone: 'success' };
    case 'no_meaningful_change':
      return { label: 'No meaningful change', tone: 'neutral' };
    case 'worsened_consistency':
      return { label: 'Worsened consistency', tone: 'warning' };
    case 'insufficient_data':
      return { label: 'Insufficient data', tone: 'neutral' };
    case 'interrupted':
      return { label: 'Interrupted comparison', tone: 'error' };
  }
}

function formatSecClock(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export interface WorkoutReportViewProps {
  requestedSessionId: string | null;
  session: StoredWorkoutSession | null;
  totalStoredCount: number;
  onNavigate: (path: string) => void;
}

/**
 * Pure read-only Stitch-aligned Workout Completion Report view.
 * Never mutates workout storage or fabricates metrics missing from the stored record.
 */
export function WorkoutReportView({
  requestedSessionId,
  session,
  totalStoredCount,
  onNavigate,
}: WorkoutReportViewProps) {
  if (!session) {
    const isMissingSpecificId = Boolean(requestedSessionId);
    return (
      <div className="flex flex-col gap-6">
        <header className="border-b border-outline pb-5">
          <span className="text-xs font-semibold text-primary">Workout report</span>
          <h1 className="mt-1 font-display text-3xl font-medium text-on-surface">
            {isMissingSpecificId ? 'Requested session not found' : 'No workout sessions recorded yet'}
          </h1>
        </header>

        <EmptyState
          title={
            isMissingSpecificId
              ? `Session "${requestedSessionId}" does not exist in local storage`
              : 'Complete a workout session to generate your report'
          }
          description={
            isMissingSpecificId
              ? `Searched ${totalStoredCount} stored session(s). FORMOS does not substitute another session when an explicit report ID is missing.`
              : 'Actual repetition counts, durations, coaching cues, and verification metrics appear here once saved.'
          }
          action={
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="primary" onClick={() => onNavigate('/history')}>
                View Workout History
              </Button>
              <Button size="sm" variant="secondary" onClick={() => onNavigate('/workouts')}>
                Workout Planner
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  const statusMeta = getSessionStatusBadge(session.status);
  const repDurations = session.repDurationsMs ?? [];
  const calculatedMeanMs =
    repDurations.length > 0
      ? repDurations.reduce((a, b) => a + b, 0) / repDurations.length
      : session.averageRepDurationSec !== null
        ? session.averageRepDurationSec * 1000
        : null;
  const maxRepMs = repDurations.length > 0 ? Math.max(...repDurations, 4000) : 4000;

  const exerciseId = resolveSessionExerciseId(session);
  const exerciseDef = tryGetExerciseDefinition(exerciseId);
  const exerciseLabel = exerciseDef?.displayName ?? 'Bodyweight Squat';
  const isTimedHold =
    session.measurementType === 'timed_hold' || exerciseId === 'forearm_plank';
  const validHoldSec = Math.round(((session.validHoldDurationMs ?? 0) / 1000) * 10) / 10;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col justify-between gap-4 border-b border-outline pb-5 lg:flex-row lg:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={statusMeta.tone} dot>
              {statusMeta.label}
            </Badge>
            <Badge tone="neutral">{exerciseLabel}</Badge>
            <Badge tone="neutral">Read-only report · Persisted</Badge>
            <code className="rounded border border-outline bg-surface px-2 py-0.5 text-[11px] text-muted">
              {session.id}
            </code>
          </div>
          <h1 className="mt-2 font-display text-3xl font-medium tracking-tight text-on-surface lg:text-4xl">
            {exerciseLabel} Session Report
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            {new Date(session.timestampIso).toLocaleString()} · Recorded locally via FORMOS CV engine
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            onClick={() => onNavigate('/overview')}
            icon={<ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Return to Overview
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onNavigate('/workouts')}
            icon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Start Another Workout
          </Button>
        </div>
      </header>

      {/* Session Metrics Grid */}
      <section aria-label="Recorded session overview" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card tone="low" padding="md" className="flex flex-col gap-1">
          <span className="inline-flex items-center gap-1.5 text-xs text-muted">
            <Dumbbell className="h-3.5 w-3.5" aria-hidden="true" />
            {isTimedHold ? 'Valid hold duration' : 'Valid repetitions'}
          </span>
          <span className="font-metric text-3xl font-semibold text-primary tabular-nums">
            {isTimedHold ? `${validHoldSec}s` : session.validReps}
            {!isTimedHold && typeof session.targetReps === 'number' ? (
              <span className="text-lg text-on-surface-variant"> / {session.targetReps}</span>
            ) : isTimedHold && typeof session.holdTargetSeconds === 'number' ? (
              <span className="text-lg text-on-surface-variant"> / {session.holdTargetSeconds}s</span>
            ) : null}
          </span>
          <span className="text-[11px] text-muted tabular-nums">
            {isTimedHold
              ? 'Aligned tracked hold time only'
              : `Incomplete attempts: ${session.incompleteReps}`}
          </span>
        </Card>

        <Card tone="low" padding="md" className="flex flex-col gap-1">
          <span className="inline-flex items-center gap-1.5 text-xs text-muted">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            Session duration
          </span>
          <span className="font-metric text-3xl font-semibold text-on-surface tabular-nums">
            {formatSecClock(session.durationSec)}
          </span>
          <span className="text-[11px] text-muted tabular-nums">
            {typeof session.completedSets === 'number'
              ? `${session.completedSets} set(s) recorded`
              : 'Sets unavailable'}
          </span>
        </Card>

        <Card tone="low" padding="md" className="flex flex-col gap-1">
          <span className="text-xs text-muted">Mean rep duration</span>
          <span className="font-metric text-3xl font-semibold text-on-surface tabular-nums">
            {calculatedMeanMs !== null ? `${(calculatedMeanMs / 1000).toFixed(2)}s` : 'Unavailable'}
          </span>
          <span className="text-[11px] text-muted">
            Tempo: {session.averageTempoNotation ?? 'Unavailable'}
          </span>
        </Card>

        <Card tone="low" padding="md" className="flex flex-col gap-1">
          <span className="text-xs text-muted">
            {exerciseId === 'bodyweight_squat' ? 'Average squat depth' : 'Tracked metrics'}
          </span>
          <span className="font-metric text-2xl font-semibold text-on-surface">
            {exerciseId === 'bodyweight_squat'
              ? (session.averageDepth ?? 'Unavailable')
              : `${Object.keys(session.exerciseMetricsSnapshot ?? {}).length} metric(s)`}
          </span>
          <span className="text-[11px] text-muted">Camera pose telemetry only</span>
        </Card>
      </section>

      {/* Rep Duration Chart + Coaching & Verification Outcomes */}
      <section className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <Card tone="low" padding="md" className="flex flex-col gap-4 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-base font-semibold text-on-surface">
              Recorded repetition durations
            </h2>
            <span className="text-xs text-muted tabular-nums">
              {repDurations.length} measured rep{repDurations.length === 1 ? '' : 's'}
            </span>
          </div>

          {repDurations.length === 0 ? (
            <EmptyState
              title="Rep-by-rep timing unavailable"
              description="Individual repetition durations were not persisted for this session."
            />
          ) : (
            <div className="w-full overflow-x-auto rounded-[14px] border border-outline bg-surface p-4">
              <svg
                viewBox={`0 0 ${Math.max(420, repDurations.length * 56 + 40)} 180`}
                className="h-auto w-full"
                role="img"
                aria-label="Persisted repetition durations bar chart"
              >
                <line
                  x1="20"
                  y1="145"
                  x2={Math.max(400, repDurations.length * 56 + 20)}
                  y2="145"
                  stroke="#2C302C"
                  strokeWidth="1"
                />
                {repDurations.map((ms, idx) => {
                  const h = Math.max(8, Math.round((ms / maxRepMs) * 110));
                  const x = 30 + idx * 56;
                  const y = 145 - h;
                  return (
                    <g key={idx}>
                      <rect x={x} y={y} width="36" height={h} rx="6" fill="#C7F950" />
                      <text x={x + 18} y={y - 6} textAnchor="middle" fill="#F5F5F5" fontSize="11">
                        {(ms / 1000).toFixed(1)}s
                      </text>
                      <text x={x + 18} y="164" textAnchor="middle" fill="#858985" fontSize="10">
                        R{idx + 1}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}

          {/* Session Notes */}
          <div className="border-t border-outline-variant pt-4">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-on-surface">
              <FileText className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Session notes
            </h3>
            {session.notes.length === 0 ? (
              <p className="mt-1.5 text-xs text-muted">No user notes attached to this session.</p>
            ) : (
              <ul className="mt-2 space-y-1.5 text-xs text-on-surface-variant">
                {session.notes.map((note, idx) => (
                  <li key={idx} className="rounded-lg border border-outline bg-surface px-3 py-2">
                    {note}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <div className="flex flex-col gap-5 lg:col-span-5">
          {/* Coaching Verification Outcomes */}
          <Card tone="low" padding="md" className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 font-headline text-base font-semibold text-on-surface">
                <Activity className="h-4 w-4 text-primary" aria-hidden="true" />
                Coaching verification
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('/coaching/verification')}
                className="text-xs font-semibold text-primary hover:underline"
              >
                Open Verification →
              </button>
            </div>

            {isTimedHold ? (
              <p className="text-xs text-on-surface-variant">
                Repetition-tempo verification does not apply to static isometric timed holds ({exerciseLabel}).
              </p>
            ) : !session.coachingVerifications || session.coachingVerifications.length === 0 ? (
              <p className="text-xs text-on-surface-variant">
                No completed tempo verification records were stored during this session.
              </p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {session.coachingVerifications.map((ver) => {
                  const meta = getVerificationBadge(ver.outcome);
                  return (
                    <li
                      key={ver.verificationId}
                      className="rounded-[12px] border border-outline bg-surface p-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-on-surface">
                          Cue: &ldquo;{ver.coachingInstruction}&rdquo;
                        </span>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </div>
                      <p className="mt-1.5 text-on-surface-variant">{ver.explanation}</p>
                      <p className="mt-1 text-[11px] text-muted tabular-nums">
                        Samples: {ver.baselineMeasurementsMs.length} before →{' '}
                        {ver.postCoachingMeasurementsMs.length} after (observed comparison only; not
                        causal proof)
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {/* Complete Persisted Coaching History & Replay */}
          <TrainerFeedbackPanel
            latestEvent={
              session.coachingEvents?.[0]
                ? {
                    id: session.coachingEvents[0].id,
                    type: session.coachingEvents[0].type as never,
                    category: session.coachingEvents[0].category as never,
                    severity: session.coachingEvents[0].severity as never,
                    priority: 3,
                    timestampMs: session.coachingEvents[0].timestampMs,
                    relativeSessionMs: session.coachingEvents[0].relativeSessionMs,
                    message: session.coachingEvents[0].message,
                    measuredValue: session.coachingEvents[0].triggeringMetric ?? null,
                    confidence: null,
                    repNumber: session.coachingEvents[0].repIndex ?? null,
                    repIndex: session.coachingEvents[0].repIndex ?? null,
                    holdDurationMs: session.coachingEvents[0].holdDurationMs ?? null,
                    sessionId: session.id,
                    exerciseId: session.coachingEvents[0].exerciseId ?? exerciseId,
                    spokenDeliveryState: session.coachingEvents[0].spokenDeliveryState,
                    deliveryProvider: session.coachingEvents[0].deliveryProvider,
                  }
                : null
            }
            history={(session.coachingEvents ?? []).map((ev) => ({
              id: ev.id,
              type: ev.type as never,
              category: ev.category as never,
              severity: ev.severity as never,
              priority: 3,
              timestampMs: ev.timestampMs,
              relativeSessionMs: ev.relativeSessionMs,
              message: ev.message,
              measuredValue: ev.triggeringMetric ?? null,
              confidence: null,
              repNumber: ev.repIndex ?? null,
              repIndex: ev.repIndex ?? null,
              holdDurationMs: ev.holdDurationMs ?? null,
              sessionId: session.id,
              exerciseId: ev.exerciseId ?? exerciseId,
              spokenDeliveryState: ev.spokenDeliveryState,
              deliveryProvider: ev.deliveryProvider,
            }))}
            spokenCoachingEnabled
            currentExerciseId={exerciseId}
          />

          {/* Associated Recommendation Decisions (if stored) */}
          {session.recommendationDecisions && session.recommendationDecisions.length > 0 && (
            <Card tone="low" padding="md" className="flex flex-col gap-2">
              <h2 className="font-headline text-sm font-semibold text-on-surface">
                Associated recommendations
              </h2>
              <ul className="space-y-1.5 text-xs text-on-surface-variant">
                {session.recommendationDecisions.map((dec) => (
                  <li key={dec.recommendationId} className="flex justify-between">
                    <span>Target {dec.suggestedRepTarget} reps</span>
                    <Badge tone="neutral">{dec.status}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </section>

      {/* Post-Report Action Links */}
      <Card tone="low" padding="sm" className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onNavigate('/progress')}
            icon={<TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            View Progress Analytics
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onNavigate('/history')}
            icon={<History className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            View Workout History
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onNavigate('/coaching/adaptive')}
          >
            Review Adaptive Coaching
          </Button>
        </div>

        <span className="inline-flex items-center gap-1.5 text-xs text-muted">
          {session.status === 'completed' ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden="true" />
          ) : (
            <AlertTriangle className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
          )}
          Read-only persisted session report
        </span>
      </Card>
    </div>
  );
}

/** Connected /report page resolving `?sessionId=...` or falling back to latest stored session. */
export function WorkoutReportPage({
  requestedSessionId,
  onNavigate,
}: {
  requestedSessionId: string | null;
  onNavigate: (path: string) => void;
}) {
  const lastSavedSessionId = useAppStore((s) => s.lastSavedSessionId);
  const sessions = useMemo(() => {
    void lastSavedSessionId;
    return defaultWorkoutStorage.loadSessions();
  }, [lastSavedSessionId]);

  const resolvedSession = useMemo(() => {
    if (requestedSessionId) {
      return sessions.find((s) => s.id === requestedSessionId) ?? null;
    }
    return sessions.find((s) => s.status === 'completed') ?? sessions[0] ?? null;
  }, [sessions, requestedSessionId]);

  return (
    <WorkoutReportView
      requestedSessionId={requestedSessionId}
      session={resolvedSession}
      totalStoredCount={sessions.length}
      onNavigate={onNavigate}
    />
  );
}

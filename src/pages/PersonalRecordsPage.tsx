import { useMemo, useState } from 'react';
import { Award, Dumbbell, ExternalLink, History, TrendingUp } from 'lucide-react';
import { EXERCISE_CATALOGUE, getExerciseDefinition } from '../exercises/exerciseRegistry';
import type { SupportedExerciseId } from '../exercises/exerciseTypes';
import {
  computePersonalRecord,
  defaultWorkoutStorage,
  resolveSessionExerciseId,
  type StoredWorkoutSession,
} from '../services/workoutStorage';
import { useAppStore } from '../stores/appStore';
import { Badge, Button, Card, EmptyState } from '../components/ui';

export interface RepMilestone {
  sessionId: string;
  achievedAtIso: string;
  value: number;
  previousBest: number | null;
}

/**
 * Pure deterministic chronological milestone reconstruction from eligible completed sessions.
 * Cancelled and incomplete sessions never contribute to personal records.
 */
export function computeRepProgressionMilestones(
  sessions: readonly StoredWorkoutSession[],
): RepMilestone[] {
  const completedAsc = [...sessions]
    .filter((s) => s.status === 'completed' && s.validReps > 0)
    .sort((a, b) => Date.parse(a.timestampIso) - Date.parse(b.timestampIso));

  const milestones: RepMilestone[] = [];
  let runningMax = 0;

  for (const session of completedAsc) {
    if (session.validReps > runningMax) {
      milestones.push({
        sessionId: session.id,
        achievedAtIso: session.timestampIso,
        value: session.validReps,
        previousBest: runningMax > 0 ? runningMax : null,
      });
      runningMax = session.validReps;
    }
  }

  return milestones;
}

export interface PersonalRecordsViewProps {
  sessions: StoredWorkoutSession[];
  onOpenReport: (sessionId: string) => void;
  onNavigate: (path: string) => void;
}

/**
 * Pure presentational Stitch-aligned Personal Records page.
 * Computes only real deterministic squat records (max_repetitions, best_session, best_squat_depth).
 */
export function PersonalRecordsView({
  sessions,
  onOpenReport,
  onNavigate,
}: PersonalRecordsViewProps) {
  const [selectedExerciseId, setSelectedExerciseId] =
    useState<SupportedExerciseId>('bodyweight_squat');

  const exDef = getExerciseDefinition(selectedExerciseId);
  const isTimedHold = exDef.measurementType === 'timed_hold';

  const exerciseSessions = useMemo(
    () => sessions.filter((s) => resolveSessionExerciseId(s) === selectedExerciseId),
    [selectedExerciseId, sessions],
  );

  const primaryRecord = useMemo(
    () =>
      computePersonalRecord(
        sessions,
        isTimedHold ? 'longest_hold_sec' : 'max_repetitions',
        selectedExerciseId,
      ),
    [isTimedHold, selectedExerciseId, sessions],
  );
  const bestSession = useMemo(
    () => computePersonalRecord(sessions, 'best_session', selectedExerciseId),
    [selectedExerciseId, sessions],
  );
  const bestDepth = useMemo(
    () => computePersonalRecord(sessions, 'best_squat_depth', selectedExerciseId),
    [selectedExerciseId, sessions],
  );
  const progression = useMemo(
    () => computeRepProgressionMilestones(exerciseSessions),
    [exerciseSessions],
  );

  const hasAnyRecord =
    primaryRecord.hasRecord || bestSession.hasRecord || bestDepth.hasRecord;
  const previousRepMilestone =
    progression.length >= 2 ? progression[progression.length - 2] : null;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col justify-between gap-4 border-b border-outline pb-5 lg:flex-row lg:items-end">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
            <Award className="h-3.5 w-3.5" aria-hidden="true" />
            Personal records · Strictly isolated per exercise
          </span>
          <h1 className="mt-1 font-display text-3xl font-medium tracking-tight text-on-surface lg:text-4xl">
            Better than your previous best.
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            Every milestone is computed strictly from stored completed sessions for the selected exercise (never mixing plank seconds with repetition counts or squat depth).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter personal records by exercise"
            value={selectedExerciseId}
            onChange={(e) => setSelectedExerciseId(e.target.value as SupportedExerciseId)}
            className="rounded-lg border border-outline bg-surface px-3 py-1.5 text-xs font-semibold text-on-surface"
          >
            {EXERCISE_CATALOGUE.map((ex) => (
              <option key={ex.exerciseId} value={ex.exerciseId}>
                {ex.displayName}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onNavigate('/workouts')}
            icon={<Dumbbell className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Workout Planner
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onNavigate('/history')}
            icon={<History className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            History
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onNavigate('/progress')}
            icon={<TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Progress
          </Button>
        </div>
      </header>

      {!hasAnyRecord ? (
        <EmptyState
          title={`No ${exDef.displayName} personal records achieved yet`}
          description={`Complete a ${exDef.displayName} session to set your baseline record. Opening this page never invents records.`}
          action={
            <Button size="sm" variant="primary" onClick={() => onNavigate('/workouts')}>
              Prepare Workout
            </Button>
          }
        />
      ) : (
        <>
          <section className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
            {/* Featured Record */}
            <Card
              tone="low"
              padding="lg"
              className="flex flex-col justify-between gap-5 border-primary/60 lg:col-span-5"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-primary">
                    Featured record
                  </span>
                  <Badge tone="primary">{exDef.displayName}</Badge>
                </div>

                <div className="mt-3 font-metric text-5xl font-semibold text-primary tabular-nums">
                  {primaryRecord.hasRecord && primaryRecord.value !== null
                    ? primaryRecord.value
                    : '—'}{' '}
                  {!isTimedHold && (
                    <span className="text-xl text-on-surface">reps</span>
                  )}
                </div>
                <p className="mt-1 text-sm text-on-surface-variant">{primaryRecord.details}</p>
              </div>

              <div className="grid grid-cols-2 gap-3 border-t border-outline-variant pt-4 text-xs tabular-nums">
                <div>
                  <span className="block text-[11px] text-muted">Previous milestone</span>
                  <span className="font-metric text-lg font-semibold text-on-surface">
                    {previousRepMilestone ? `${previousRepMilestone.value} reps` : 'Initial PR'}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-muted">Achieved on</span>
                  <span className="font-semibold text-on-surface">
                    {primaryRecord.achievedAtIso
                      ? new Date(primaryRecord.achievedAtIso).toLocaleDateString()
                      : 'Unavailable'}
                  </span>
                </div>
              </div>

              {primaryRecord.sessionId && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => onOpenReport(primaryRecord.sessionId!)}
                  icon={<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  View source session report
                </Button>
              )}
            </Card>

            {/* Chronological Repetition Progression */}
            <Card tone="low" padding="md" className="flex flex-col justify-between gap-4 lg:col-span-7">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-headline text-base font-semibold text-on-surface">
                    {exDef.displayName} progression
                  </h2>
                  <p className="text-xs text-on-surface-variant">
                    Chronological progression across completed workouts
                  </p>
                </div>
                <span className="text-xs text-muted tabular-nums">
                  {progression.length} milestone{progression.length === 1 ? '' : 's'}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                {progression.map((m, idx) => {
                  const isCurrent = idx === progression.length - 1;
                  const delta = m.previousBest !== null ? m.value - m.previousBest : null;
                  return (
                    <button
                      key={m.sessionId}
                      type="button"
                      onClick={() => onOpenReport(m.sessionId)}
                      className={`flex flex-col gap-1 rounded-[14px] border p-3.5 text-left transition-colors hover:border-primary ${
                        isCurrent ? 'border-primary bg-surface' : 'border-outline bg-surface'
                      }`}
                    >
                      <span className="text-[11px] font-semibold text-muted">
                        {new Date(m.achievedAtIso).toLocaleDateString()}
                        {isCurrent ? ' · Current' : ''}
                      </span>
                      <span className="font-metric text-2xl font-semibold text-on-surface tabular-nums">
                        {m.value} reps
                      </span>
                      <span className="text-xs text-success">
                        {delta !== null ? `+${delta} reps` : 'Baseline'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </Card>
          </section>

          {/* All Deterministic Supported Record Categories */}
          <Card tone="low" padding="md" className="flex flex-col gap-3">
            <h2 className="font-headline text-base font-semibold text-on-surface">
              Supported record categories
            </h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {[
                {
                  title: isTimedHold ? 'Longest hold' : 'Max repetitions',
                  rec: primaryRecord,
                },
                { title: 'Best session', rec: bestSession },
                ...(selectedExerciseId === 'bodyweight_squat'
                  ? [{ title: 'Best average squat depth', rec: bestDepth }]
                  : []),
              ].map(({ title, rec }) => (
                <div
                  key={rec.metric}
                  className="flex flex-col justify-between gap-2 rounded-[14px] border border-outline bg-surface p-4 text-xs"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-on-surface">{title}</span>
                      <Badge tone={rec.hasRecord ? 'success' : 'neutral'}>
                        {rec.hasRecord ? 'Recorded' : 'None'}
                      </Badge>
                    </div>
                    <p className="mt-1.5 font-metric text-lg font-semibold text-primary tabular-nums">
                      {rec.hasRecord && rec.value !== null ? String(rec.value) : 'Unavailable'}
                    </p>
                    <p className="mt-1 text-on-surface-variant">{rec.details}</p>
                  </div>
                  {rec.sessionId && (
                    <button
                      type="button"
                      onClick={() => onOpenReport(rec.sessionId!)}
                      className="self-start font-semibold text-primary hover:underline"
                    >
                      Open report →
                    </button>
                  )}
                </div>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

/** Connected /records page wired to real persisted sessions. */
export function PersonalRecordsPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const lastSavedSessionId = useAppStore((s) => s.lastSavedSessionId);
  const sessions = useMemo(() => {
    void lastSavedSessionId;
    return defaultWorkoutStorage.loadSessions();
  }, [lastSavedSessionId]);

  return (
    <PersonalRecordsView
      sessions={sessions}
      onOpenReport={(id) => onNavigate(`/report?sessionId=${encodeURIComponent(id)}`)}
      onNavigate={onNavigate}
    />
  );
}

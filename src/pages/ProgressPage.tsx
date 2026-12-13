import { useEffect, useMemo, useState } from 'react';
import { Activity, Award, CheckCircle2, Clock, Dumbbell, Mic, TrendingUp } from 'lucide-react';
import type { TrainingProfile } from '../../server/trainingProfileTypes';
import type { CoachingVerificationResult } from '../engines/coachingVerificationTypes';
import {
  classifyTrainingProfileError,
  fetchTrainingProfile,
  type ClassifiedApiError,
} from '../features/profile/trainingProfileClient';
import {
  computePersonalRecord,
  defaultWorkoutStorage,
  type StoredWorkoutSession,
} from '../services/workoutStorage';
import { useAppStore } from '../stores/appStore';
import { Badge, Button, Card, EmptyState, ErrorState, MetricCard } from '../components/ui';

export type ProgressTimeFilter = '7d' | '30d' | 'all';
export type ProgressChartMetric = 'reps' | 'duration' | 'avg_rep_sec';

export interface ProgressSnapshotSummary {
  completedCount: number;
  incompleteCount: number;
  cancelledCount: number;
  totalValidReps: number;
  totalDurationSec: number;
  avgDurationSec: number | null;
  consistencyLabel: string;
  dataStatus: 'no_data' | 'limited_data' | 'sufficient_data';
  filteredCompletedChronological: StoredWorkoutSession[];
  verifications: CoachingVerificationResult[];
}

/** Pure deterministic aggregation honoring time filters & excluding incomplete/cancelled reps from progression. */
export function computeLocalProgressSummary(
  sessions: readonly StoredWorkoutSession[],
  timeFilter: ProgressTimeFilter,
  nowMs = Date.now(),
): ProgressSnapshotSummary {
  const cutoffMs =
    timeFilter === '7d'
      ? nowMs - 7 * 86_400_000
      : timeFilter === '30d'
        ? nowMs - 30 * 86_400_000
        : null;

  const scoped = sessions.filter((s) => {
    if (cutoffMs === null) return true;
    const ts = Date.parse(s.timestampIso);
    return !Number.isNaN(ts) && ts >= cutoffMs;
  });

  const completed = scoped
    .filter((s) => s.status === 'completed')
    .sort((a, b) => Date.parse(a.timestampIso) - Date.parse(b.timestampIso));
  const incompleteCount = scoped.filter((s) => s.status === 'incomplete').length;
  const cancelledCount = scoped.filter((s) => s.status === 'cancelled').length;

  const totalValidReps = completed.reduce((acc, s) => acc + s.validReps, 0);
  const measuredDurSessions = completed.filter((s) => s.durationSec > 0);
  const totalDurationSec = measuredDurSessions.reduce((acc, s) => acc + s.durationSec, 0);
  const avgDurationSec =
    measuredDurSessions.length > 0 ? totalDurationSec / measuredDurSessions.length : null;

  const dataStatus =
    completed.length === 0
      ? 'no_data'
      : completed.length < 3
        ? 'limited_data'
        : 'sufficient_data';

  const consistencyLabel =
    completed.length < 2
      ? 'Insufficient data'
      : completed.length >= 3
        ? `${completed.length} completed sessions`
        : 'Building baseline';

  const verifications: CoachingVerificationResult[] = [];
  for (const s of [...scoped].sort((a, b) => Date.parse(b.timestampIso) - Date.parse(a.timestampIso))) {
    if (s.coachingVerifications) {
      verifications.push(...s.coachingVerifications);
    }
  }

  return {
    completedCount: completed.length,
    incompleteCount,
    cancelledCount,
    totalValidReps,
    totalDurationSec,
    avgDurationSec,
    consistencyLabel,
    dataStatus,
    filteredCompletedChronological: completed,
    verifications,
  };
}

export interface ProgressViewProps {
  sessions: StoredWorkoutSession[];
  profile: TrainingProfile | null;
  backendError: string | null;
  backendErrorInfo?: ClassifiedApiError | null;
  onNavigate: (path: string) => void;
}

/**
 * Pure presentational Stitch-aligned Progress Analytics view.
 * Filters completed sessions accurately by window (7d / 30d / all) without fabricating trends.
 */
export function ProgressView({
  sessions,
  profile,
  backendError,
  backendErrorInfo,
  onNavigate,
}: ProgressViewProps) {
  const [timeFilter, setTimeFilter] = useState<ProgressTimeFilter>('all');
  const [chartMetric, setChartMetric] = useState<ProgressChartMetric>('reps');

  const summary = useMemo(
    () => computeLocalProgressSummary(sessions, timeFilter),
    [sessions, timeFilter],
  );

  const maxRepsPr = useMemo(
    () => computePersonalRecord(sessions, 'max_repetitions'),
    [sessions],
  );
  const resolvedBackendError =
    backendErrorInfo ?? (backendError ? classifyTrainingProfileError(backendError, 'progress') : null);

  const chartSessions = summary.filteredCompletedChronological.slice(-8);
  const chartValues = chartSessions.map((s) => {
    if (chartMetric === 'reps') return s.validReps;
    if (chartMetric === 'duration') return s.durationSec;
    return s.averageRepDurationSec ?? 0;
  });
  const maxChartVal = Math.max(1, ...chartValues);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 border-b border-outline pb-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
                <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                Performance analytics · Multi-exercise tracking
              </span>
              <Badge tone={summary.dataStatus === 'sufficient_data' ? 'success' : 'neutral'}>
                {summary.dataStatus.replace(/_/g, ' ')} ({summary.completedCount} completed)
              </Badge>
            </div>
            <h1 className="mt-1 font-display text-3xl font-medium tracking-tight text-on-surface lg:text-4xl">
              Progress is built, not given.
            </h1>
            <p className="mt-1 text-sm text-on-surface-variant">
              Only eligible completed workouts contribute to progression trends and PR calculations.
              Incomplete ({summary.incompleteCount}) and cancelled ({summary.cancelledCount}) sessions
              are reported separately.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(['7d', '30d', 'all'] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeFilter(tf)}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  timeFilter === tf
                    ? 'border-primary bg-primary-container text-primary'
                    : 'border-outline bg-surface-container-low text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {tf === '7d' ? 'Last 7 days' : tf === '30d' ? 'Last 30 days' : 'All time'}
              </button>
            ))}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onNavigate('/trainer')}
              icon={<Mic className="h-3.5 w-3.5 text-primary" aria-hidden="true" />}
            >
              Ask AI Trainer
            </Button>
          </div>
        </div>
      </header>

      {resolvedBackendError && (
        <ErrorState
          title={resolvedBackendError.title}
          message={`${resolvedBackendError.message} Local deterministic session totals remain accurate below.`}
        />
      )}

      {/* Top Metrics */}
      <section aria-label="Progress summary metrics" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricCard
          label="Completed workouts"
          value={summary.completedCount}
          sublabel={`${summary.incompleteCount} incomplete · ${summary.cancelledCount} cancelled`}
          accent={summary.completedCount > 0 ? 'primary' : 'default'}
          icon={<CheckCircle2 className="h-4 w-4" />}
        />
        <MetricCard
          label="Total valid reps"
          value={summary.totalValidReps}
          sublabel="Eligible completed sessions"
          icon={<Dumbbell className="h-4 w-4" />}
        />
        <MetricCard
          label="Avg session duration"
          value={summary.avgDurationSec !== null ? `${Math.round(summary.avgDurationSec)}s` : 'Unavailable'}
          sublabel={`Total measured: ${Math.round(summary.totalDurationSec)}s`}
          icon={<Clock className="h-4 w-4" />}
        />
        <MetricCard
          label="Repetition PR (all-time)"
          value={
            maxRepsPr.hasRecord && maxRepsPr.value !== null ? `${maxRepsPr.value} reps` : 'No record yet'
          }
          sublabel="Repetition-based sessions"
          accent={maxRepsPr.hasRecord ? 'success' : 'default'}
          icon={<Award className="h-4 w-4" />}
        />
      </section>

      {/* Chart + Backend Trend Panel */}
      <section className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        <Card tone="low" padding="md" className="flex flex-col justify-between gap-4 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-base font-semibold text-on-surface">
                {chartMetric === 'reps'
                  ? 'Valid repetitions over time'
                  : chartMetric === 'duration'
                    ? 'Session duration over time (seconds)'
                    : 'Average repetition duration (seconds)'}
              </h2>
              <span className="text-xs text-muted tabular-nums">
                {chartSessions.length} completed session(s) in window
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'reps', label: 'Repetitions' },
                  { id: 'duration', label: 'Duration' },
                  { id: 'avg_rep_sec', label: 'Tempo speed' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setChartMetric(m.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                    chartMetric === m.id
                      ? 'border-primary bg-primary-container text-primary'
                      : 'border-outline bg-surface text-on-surface-variant'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {chartSessions.length === 0 ? (
            <EmptyState
              title="No completed sessions in selected range"
              description="Complete a workout session or switch the time filter to All time."
            />
          ) : (
            <div className="w-full overflow-x-auto rounded-[14px] border border-outline bg-surface p-4">
              <svg
                viewBox="0 0 600 200"
                className="h-auto w-full min-w-[420px]"
                role="img"
                aria-label="Progress bar chart across completed sessions"
              >
                <line x1="32" y1="165" x2="580" y2="165" stroke="#2C302C" strokeWidth="1" />
                {chartSessions.map((session, idx) => {
                  const val = chartValues[idx] ?? 0;
                  const h = Math.max(6, Math.round((val / maxChartVal) * 120));
                  const step = Math.floor(540 / chartSessions.length);
                  const barW = Math.min(44, Math.max(24, step - 16));
                  const x = 40 + idx * step;
                  const y = 165 - h;
                  const label =
                    chartMetric === 'avg_rep_sec'
                      ? val > 0
                        ? `${val.toFixed(1)}s`
                        : '—'
                      : chartMetric === 'duration'
                        ? `${Math.round(val)}s`
                        : String(val);

                  return (
                    <g key={session.id}>
                      <rect
                        x={x}
                        y={y}
                        width={barW}
                        height={h}
                        rx="6"
                        fill={idx === chartSessions.length - 1 ? '#C7F950' : '#A3A7A0'}
                      />
                      <text
                        x={x + barW / 2}
                        y={y - 6}
                        textAnchor="middle"
                        fill="#F5F5F5"
                        fontSize="11"
                      >
                        {label}
                      </text>
                      <text
                        x={x + barW / 2}
                        y="184"
                        textAnchor="middle"
                        fill="#858985"
                        fontSize="10"
                      >
                        {new Date(session.timestampIso).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </Card>

        {/* Backend Trends & Insufficient Data Protection */}
        <Card tone="low" padding="md" className="flex flex-col justify-between gap-4 lg:col-span-4">
          <div className="flex flex-col gap-3">
            <h2 className="font-headline text-base font-semibold text-on-surface">
              Training profile trends
            </h2>
            {!profile ? (
              <p className="text-xs text-on-surface-variant">
                Deterministic backend trends appear when connected to `/api/training-profile/analyze`.
              </p>
            ) : (
              <dl className="space-y-3 text-xs">
                <div className="rounded-xl border border-outline bg-surface p-3">
                  <dt className="text-muted">Repetitions trend</dt>
                  <dd className="mt-0.5 font-semibold text-on-surface">
                    {profile.performanceTrends.repetitionsTrend.direction.replace(/_/g, ' ')} (
                    {profile.performanceTrends.repetitionsTrend.sampleCount} samples)
                  </dd>
                  <p className="mt-1 text-[11px] text-on-surface-variant">
                    {profile.performanceTrends.repetitionsTrend.reason}
                  </p>
                </div>

                <div className="rounded-xl border border-outline bg-surface p-3">
                  <dt className="text-muted">Workout frequency</dt>
                  <dd className="mt-0.5 font-semibold text-on-surface tabular-nums">
                    {profile.frequency.workoutsLast7Days} in last 7d ·{' '}
                    {profile.frequency.consistencyStatus.replace(/_/g, ' ')}
                  </dd>
                  <p className="mt-1 text-[11px] text-on-surface-variant">
                    {profile.frequency.consistencyReason}
                  </p>
                </div>

                <div className="rounded-xl border border-outline bg-surface p-3">
                  <dt className="text-muted">Form quality trend</dt>
                  <dd className="mt-0.5 font-semibold text-on-surface">
                    {profile.performanceTrends.formQualityTrend.direction.replace(/_/g, ' ')}
                  </dd>
                  <p className="mt-1 text-[11px] text-on-surface-variant">
                    {profile.performanceTrends.formQualityTrend.reason}
                  </p>
                </div>
              </dl>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-outline-variant pt-3 text-xs">
            <button
              type="button"
              onClick={() => onNavigate('/records')}
              className="font-semibold text-primary hover:underline"
            >
              Personal Records →
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/history')}
              className="font-semibold text-on-surface-variant hover:text-on-surface"
            >
              History →
            </button>
          </div>
        </Card>
      </section>

      {/* Coaching Verification History Summary */}
      <Card tone="low" padding="md" className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 font-headline text-base font-semibold text-on-surface">
            <Activity className="h-4 w-4 text-primary" aria-hidden="true" />
            Coaching verification history (filtered window)
          </h2>
          <span className="text-xs text-muted tabular-nums">
            {summary.verifications.length} record{summary.verifications.length === 1 ? '' : 's'}
          </span>
        </div>

        {summary.verifications.length === 0 ? (
          <p className="text-xs text-on-surface-variant">
            No coaching verification records found in this time range.
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {summary.verifications.slice(0, 6).map((v) => (
              <li
                key={v.verificationId}
                className="rounded-xl border border-outline bg-surface p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-on-surface">
                    {v.outcome.replace(/_/g, ' ')}
                  </span>
                  <span className="text-muted tabular-nums">
                    {new Date(v.finalizedAtIso).toLocaleDateString()}
                  </span>
                </div>
                <p className="mt-1 text-on-surface-variant">{v.explanation}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

/** Connected /progress page combining local deterministic history filtering + /api/training-profile/analyze. */
export function ProgressPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const lastSavedSessionId = useAppStore((s) => s.lastSavedSessionId);
  const [profile, setProfile] = useState<TrainingProfile | null>(null);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [backendErrorInfo, setBackendErrorInfo] = useState<ClassifiedApiError | null>(null);

  const sessions = useMemo(() => {
    void lastSavedSessionId;
    return defaultWorkoutStorage.loadSessions();
  }, [lastSavedSessionId]);

  useEffect(() => {
    let cancelled = false;
    const ctrl = new AbortController();
    fetchTrainingProfile({ signal: ctrl.signal })
      .then((res) => {
        if (!cancelled) {
          setProfile(res);
          setBackendError(null);
          setBackendErrorInfo(null);
        }
      })
      .catch((err) => {
        if (!cancelled && !(err instanceof Error && err.name === 'AbortError')) {
          const classified = classifyTrainingProfileError(err, 'progress');
          if (classified.diagnosticDetails) {
            useAppStore.getState().addDiagnostic({
              level: 'warn',
              subsystem: 'server',
              message: `Progress API (${classified.kind}): ${classified.diagnosticDetails}`,
            });
          }
          setBackendErrorInfo(classified);
          setBackendError(classified.message);
        }
      });
    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, [lastSavedSessionId]);

  return (
    <ProgressView
      sessions={sessions}
      profile={profile}
      backendError={backendError}
      backendErrorInfo={backendErrorInfo}
      onNavigate={onNavigate}
    />
  );
}

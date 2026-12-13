import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Clock,
  Dumbbell,
  FastForward,
  Flag,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer,
  XCircle,
} from 'lucide-react';
import { computeSquatSessionSummary } from '../../engines/squatAnalysis';
import type { FormIssueCode, SquatEngineState } from '../../engines/squatTypes';
import { DEFAULT_REST_SECONDS } from '../../engines/workoutLifecycle';
import { resolveEffectiveRestSeconds } from '../../engines/trainerMemoryEngine';
import { defaultRecommendationStorage } from '../../services/recommendationStorage';
import { computeActiveSessionDurationMs } from '../agent/workoutContext';
import {
  runManualCancelWorkout,
  runManualEndWorkout,
  runManualExtendRest,
  runManualPauseWorkout,
  runManualResumeWorkout,
  runManualSkipRest,
  runManualStartRest,
  runManualStartWorkout,
} from '../agent/workoutLifecycleActions';
import { useAppStore } from '../../stores/appStore';

const STATE_BADGE_STYLES: Record<SquatEngineState, string> = {
  idle: 'border-slate-700 bg-slate-800/80 text-slate-300',
  standing: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  descending: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300',
  bottom: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  ascending: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300',
  rep_completed: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
};

const ISSUE_LABELS: Record<FormIssueCode, string> = {
  excessive_torso_lean: 'Forward torso lean',
  knee_alignment_deviation: 'Knee alignment',
  left_right_asymmetry: 'Left/right asymmetry',
  incomplete_depth: 'Incomplete depth',
  unstable_tracking: 'Unstable tracking',
};

function formatAngle(value: number | null): string {
  return value !== null ? `${Math.round(value)}°` : '—';
}

export function SquatLabPanel() {
  const {
    cameraStatus,
    poseTelemetry,
    trackingConfidence,
    workout,
    squatSnapshot,
    squatSessionStartedAtMs,
    squatSessionEndedAtMs,
    pausedAtMs,
    pausedAccumulatedMs,
    pauseReason,
    restReason,
    currentSessionNotes,
    lastSavedSessionId,
    lastCompletionOutcome,
    coachingLatestEvent,
    recommendationRevision,
    trainerMemoryRecords,
    workoutSessionId,
    resetSquatSession,
  } = useAppStore();

  const [nowTickMs, setNowTickMs] = useState(() => Date.now());
  const [actionError, setActionError] = useState<string | null>(null);

  const latestStoredRec = (() => {
    void recommendationRevision;
    return defaultRecommendationStorage.loadRecords()[0] ?? null;
  })();

  const effectiveRest = resolveEffectiveRestSeconds({
    records: trainerMemoryRecords,
    defaultSeconds: DEFAULT_REST_SECONDS,
  });

  function runAction(fn: () => { ok: boolean; message: string }) {
    const res = fn();
    if (!res.ok) {
      setActionError(res.message);
    } else {
      setActionError(null);
    }
  }

  function handleEndAndSummarize() {
    runAction(() => runManualEndWorkout());
  }

  // Rest timer countdown interval is owned globally by AppRuntimeProvider across routes.
  useEffect(() => {
    if (
      squatSessionStartedAtMs === null ||
      squatSessionEndedAtMs !== null ||
      workout.status === 'paused' ||
      workout.status === 'resting'
    ) {
      return;
    }
    const timer = window.setInterval(() => setNowTickMs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [squatSessionStartedAtMs, squatSessionEndedAtMs, workout.status]);

  const sessionDurationMs =
    computeActiveSessionDurationMs(
      { squatSessionStartedAtMs, squatSessionEndedAtMs, pausedAtMs, pausedAccumulatedMs },
      nowTickMs,
    ) ?? 0;

  const summary = computeSquatSessionSummary(squatSnapshot, sessionDurationMs);
  const isEnded =
    squatSessionEndedAtMs !== null ||
    workout.status === 'completed' ||
    workout.status === 'cancelled';
  const canStartManually =
    (workout.status === 'idle' || workout.status === 'ready') && cameraStatus === 'active';
  const canPause = workout.status === 'active' || workout.status === 'resting';
  const canResume = workout.status === 'paused' || workout.status === 'resting';
  const canRest = workout.status === 'active' || workout.status === 'paused';
  const isResting = workout.status === 'resting';
  const canEnd =
    !isEnded &&
    squatSessionStartedAtMs !== null &&
    (workout.status === 'active' || workout.status === 'paused' || workout.status === 'resting');
  const canCancel =
    workout.status === 'ready' ||
    workout.status === 'active' ||
    workout.status === 'paused' ||
    workout.status === 'resting';

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/70 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
            <Dumbbell className="h-4 w-4 text-emerald-400" />
            Squat Intelligence Engine & Unified Workout Controls
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Deterministic joint geometry, unified workout lifecycle, rest timer, and explainable form
            cues{squatSnapshot.landmarkSpace ? ` (${squatSnapshot.landmarkSpace})` : ''}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded border border-slate-700 bg-slate-800/80 px-2.5 py-1 font-mono text-xs text-slate-300">
            workout: {workout.status}
            {workout.status === 'paused' && pauseReason ? ` (${pauseReason})` : ''}
            {workout.status === 'resting' && restReason ? ` (${restReason})` : ''}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-xs ${STATE_BADGE_STYLES[squatSnapshot.state]}`}
          >
            state: {squatSnapshot.state}
            {squatSnapshot.trackingPaused || workout.status === 'paused' || workout.status === 'resting'
              ? ' (paused)'
              : ''}
          </span>
        </div>
      </div>

      {/* Unified Lifecycle Action Bar */}
      <div className="mt-3 flex flex-wrap items-center gap-2 border-b border-slate-800/80 pb-3">
        <button
          type="button"
          onClick={() => runAction(() => runManualStartWorkout())}
          disabled={!canStartManually}
          className="inline-flex items-center gap-1.5 rounded border border-sky-500/40 bg-sky-600/20 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-600/30 disabled:cursor-not-allowed disabled:opacity-40"
          title={cameraStatus !== 'active' ? 'Start Camera first to prepare workout' : 'Start workout'}
        >
          <Play className="h-3.5 w-3.5" />
          Start Workout
        </button>

        <button
          type="button"
          onClick={() => runAction(() => runManualPauseWorkout('manual_pause'))}
          disabled={!canPause}
          className="inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-600/20 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-600/30 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Pause className="h-3.5 w-3.5" />
          Pause
        </button>

        <button
          type="button"
          onClick={() => runAction(() => runManualResumeWorkout())}
          disabled={!canResume}
          className="inline-flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-600/20 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-600/30 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Play className="h-3.5 w-3.5" />
          Resume
        </button>

        <button
          type="button"
          onClick={() => runAction(() => runManualStartRest())}
          disabled={!canRest}
          className="inline-flex items-center gap-1.5 rounded border border-indigo-500/40 bg-indigo-600/20 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-600/30 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Timer className="h-3.5 w-3.5" />
          Rest {effectiveRest.seconds}s
          {effectiveRest.source === 'confirmed_preference' ? ' (pref)' : ''}
        </button>

        {isResting && (
          <>
            <button
              type="button"
              onClick={() => runAction(() => runManualExtendRest(30))}
              className="inline-flex items-center gap-1 rounded border border-indigo-500/40 bg-indigo-600/20 px-2.5 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-600/30"
            >
              <Plus className="h-3.5 w-3.5" />
              +30s Rest
            </button>
            <button
              type="button"
              onClick={() => runAction(() => runManualSkipRest())}
              className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-600/20 px-2.5 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-600/30"
            >
              <FastForward className="h-3.5 w-3.5" />
              Skip Rest
            </button>
          </>
        )}

        <button
          type="button"
          onClick={handleEndAndSummarize}
          disabled={!canEnd}
          className="inline-flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-600/20 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-600/30 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Flag className="h-3.5 w-3.5" />
          {workout.status === 'completed' ? 'Session Ended' : 'End & Summarize'}
        </button>

        <button
          type="button"
          onClick={() => runAction(() => runManualCancelWorkout('manual_cancel'))}
          disabled={!canCancel}
          className="inline-flex items-center gap-1.5 rounded border border-rose-500/40 bg-rose-600/20 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-600/30 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <XCircle className="h-3.5 w-3.5" />
          Cancel Workout
        </button>

        <button
          type="button"
          onClick={() => {
            setActionError(null);
            resetSquatSession(Date.now());
          }}
          className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {isEnded ? 'New Session' : 'Reset Session'}
        </button>
      </div>

      {/* Authoritative Lifecycle Telemetry Strip */}
      <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded border border-slate-800/80 bg-slate-950/60 p-2">
          <dt className="text-[11px] text-slate-400">Exercise & Set</dt>
          <dd className="mt-0.5 font-mono text-slate-200">
            Squat • Set #{workout.currentSet}
          </dd>
        </div>
        <div className="rounded border border-slate-800/80 bg-slate-950/60 p-2">
          <dt className="text-[11px] text-slate-400">Target Progress</dt>
          <dd className="mt-0.5 font-mono text-slate-200">
            {squatSnapshot.validReps} / {workout.targetReps} reps
          </dd>
        </div>
        <div className="rounded border border-slate-800/80 bg-slate-950/60 p-2">
          <dt className="text-[11px] text-slate-400">Tracking & Confidence</dt>
          <dd className="mt-0.5 font-mono text-slate-200">
            {cameraStatus !== 'active' ? 'camera_off' : poseTelemetry.trackingStatus} (
            {trackingConfidence !== null ? trackingConfidence.toFixed(2) : '—'})
          </dd>
        </div>
        <div className="rounded border border-slate-800/80 bg-slate-950/60 p-2">
          <dt className="text-[11px] text-slate-400">Rest Timer</dt>
          <dd className="mt-0.5 font-mono text-indigo-300">
            {isResting ? `${workout.restRemainingSeconds}s remaining` : 'Inactive'}
          </dd>
        </div>
        <div className="rounded border border-slate-800/80 bg-slate-950/60 p-2">
          <dt className="text-[11px] text-slate-400">Recommendation</dt>
          <dd className="mt-0.5 font-mono text-slate-200">
            {latestStoredRec
              ? `${latestStoredRec.recommendationStatus} (${latestStoredRec.suggestedRepTarget})`
              : 'None'}
          </dd>
        </div>
        <div className="rounded border border-slate-800/80 bg-slate-950/60 p-2">
          <dt className="text-[11px] text-slate-400">Latest Coach</dt>
          <dd className="mt-0.5 truncate font-mono text-slate-200" title={coachingLatestEvent?.message}>
            {coachingLatestEvent ? coachingLatestEvent.type : 'None'}
          </dd>
        </div>
      </dl>

      {actionError && (
        <div className="mt-3 rounded border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
          {actionError}
        </div>
      )}

      {lastCompletionOutcome && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded border border-emerald-500/30 bg-emerald-950/20 px-3 py-2 text-xs text-emerald-200">
          <span>
            Session result: <strong className="font-mono uppercase">{lastCompletionOutcome.status}</strong>{' '}
            ({lastCompletionOutcome.validReps} / {lastCompletionOutcome.targetReps} valid reps)
          </span>
          <span className="font-mono text-[11px]">
            {lastCompletionOutcome.persisted ? 'Persisted to storage' : 'Persistence failed'}
          </span>
        </div>
      )}

      {/* Primary KPI row */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
          <p className="text-xs font-medium text-slate-400 uppercase">Valid Repetitions</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-4xl font-bold text-emerald-400">
              {squatSnapshot.validReps}
            </span>
            <span className="font-mono text-xs text-slate-400">
              / {workout.targetReps} target ({squatSnapshot.incompleteReps} incomplete)
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
          <p className="text-xs font-medium text-slate-400 uppercase">Knee Angles (L / R)</p>
          <div className="mt-2 flex items-baseline gap-3 font-mono text-2xl font-semibold text-slate-100">
            <span>{formatAngle(squatSnapshot.leftKneeAngleDeg)}</span>
            <span className="text-slate-600">/</span>
            <span>{formatAngle(squatSnapshot.rightKneeAngleDeg)}</span>
          </div>
          <p className="mt-1 font-mono text-[11px] text-slate-400">
            Torso lean: {formatAngle(squatSnapshot.torsoInclinationDeg)}
          </p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
          <p className="text-xs font-medium text-slate-400 uppercase">Estimated Depth</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-sky-300">
            {squatSnapshot.currentDepth ?? '—'}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Single-camera estimate (not clinical goniometry)
          </p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
          <p className="flex items-center gap-1.5 text-xs font-medium text-slate-400 uppercase">
            <Clock className="h-3.5 w-3.5 text-sky-400" />
            Repetition Tempo
          </p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-100">
            {squatSnapshot.latestTempo ? squatSnapshot.latestTempo.notation : '—'}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400">
            {squatSnapshot.currentRepElapsedMs > 0
              ? `Active rep: ${(squatSnapshot.currentRepElapsedMs / 1000).toFixed(1)}s`
              : squatSnapshot.latestTempo
                ? `Last: ${(squatSnapshot.latestTempo.totalMs / 1000).toFixed(2)}s (D-P-A)`
                : cameraStatus === 'active'
                  ? 'Stand in frame to calibrate'
                  : 'Start camera to begin'}
          </p>
        </div>
      </div>

      {/* Live Form Feedback + Completed Reps */}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-300 uppercase">
            <AlertCircle className="h-3.5 w-3.5 text-amber-400" />
            Live Form Feedback
          </h3>
          {squatSnapshot.liveFeedback.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">
              No active form alerts. Perform controlled squats in view of the camera.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {squatSnapshot.liveFeedback.map((item) => (
                <li
                  key={item.id}
                  className={`rounded border px-3 py-2 text-xs ${
                    item.severity === 'error'
                      ? 'border-rose-500/40 bg-rose-950/30 text-rose-200'
                      : 'border-amber-500/40 bg-amber-950/30 text-amber-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{item.issue}</span>
                    <span className="font-mono text-[11px] uppercase">{item.severity}</span>
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] opacity-90">{item.measurement}</p>
                  <p className="mt-1 text-slate-200">{item.correction}</p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-300 uppercase">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            Completed Repetition History
          </h3>
          {squatSnapshot.completedReps.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">No completed repetitions yet.</p>
          ) : (
            <div className="mt-3 max-h-56 overflow-y-auto">
              <table className="w-full text-left font-mono text-xs">
                <thead className="border-b border-slate-800 text-[11px] text-slate-400 uppercase">
                  <tr>
                    <th className="py-1.5 pr-2">#</th>
                    <th className="py-1.5 pr-2">Depth</th>
                    <th className="py-1.5 pr-2">Min Knee</th>
                    <th className="py-1.5 pr-2">Tempo</th>
                    <th className="py-1.5">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-slate-200">
                  {squatSnapshot.completedReps.map((rep) => (
                    <tr key={rep.repNumber}>
                      <td className="py-1.5 pr-2 text-emerald-400">{rep.repNumber}</td>
                      <td className="py-1.5 pr-2">{rep.depth}</td>
                      <td className="py-1.5 pr-2">{rep.minKneeAngleDeg.toFixed(0)}°</td>
                      <td className="py-1.5 pr-2">{rep.tempo.notation}</td>
                      <td className="py-1.5">{(rep.tempo.totalMs / 1000).toFixed(2)}s</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Session Summary */}
      <div className="mt-4 rounded-lg border border-slate-800 bg-slate-950/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-300 uppercase">
            <BarChart3 className="h-3.5 w-3.5 text-sky-400" />
            Workout Session Summary {isEnded ? '(Finalized)' : '(Live In-Memory)'}
          </h3>
          <span className="font-mono text-xs text-slate-400">
            Duration: {summary.sessionDurationSec.toFixed(1)}s
            {workoutSessionId && lastSavedSessionId === workoutSessionId ? ' • Saved' : ''}
          </span>
        </div>

        {actionError && (
          <div className="mt-3 rounded border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
            {actionError}
          </div>
        )}

        <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-3 lg:grid-cols-5">
          <div className="rounded border border-slate-800/80 bg-slate-900/60 p-2.5">
            <dt className="text-slate-400">Total attempts</dt>
            <dd className="mt-1 font-mono text-sm font-semibold text-slate-100">
              {summary.totalRepetitions}
            </dd>
          </div>
          <div className="rounded border border-slate-800/80 bg-slate-900/60 p-2.5">
            <dt className="text-slate-400">Valid reps</dt>
            <dd className="mt-1 font-mono text-sm font-semibold text-emerald-300">
              {summary.validRepetitions}
            </dd>
          </div>
          <div className="rounded border border-slate-800/80 bg-slate-900/60 p-2.5">
            <dt className="text-slate-400">Incomplete reps</dt>
            <dd className="mt-1 font-mono text-sm font-semibold text-amber-300">
              {summary.incompleteRepetitions}
            </dd>
          </div>
          <div className="rounded border border-slate-800/80 bg-slate-900/60 p-2.5">
            <dt className="text-slate-400">Avg tempo</dt>
            <dd className="mt-1 font-mono text-sm font-semibold text-slate-100">
              {summary.averageTempoNotation ?? '—'}
              {summary.averageRepDurationSec !== null
                ? ` (${summary.averageRepDurationSec.toFixed(1)}s)`
                : ''}
            </dd>
          </div>
          <div className="rounded border border-slate-800/80 bg-slate-900/60 p-2.5">
            <dt className="text-slate-400">Avg depth</dt>
            <dd className="mt-1 font-mono text-sm font-semibold text-sky-300">
              {summary.averageDepth ?? '—'}
            </dd>
          </div>
        </dl>

        <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-slate-400">
          {(Object.keys(summary.feedbackFrequency) as FormIssueCode[]).map((code) => (
            <span
              key={code}
              className="rounded border border-slate-800 bg-slate-900/70 px-2 py-1 font-mono"
            >
              {ISSUE_LABELS[code]}: {summary.feedbackFrequency[code]}
            </span>
          ))}
        </div>

        {currentSessionNotes.length > 0 && (
          <div className="mt-3 border-t border-slate-800 pt-2.5">
            <p className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Session Notes
            </p>
            <ul className="mt-1.5 space-y-1 text-xs text-slate-300">
              {currentSessionNotes.map((note, idx) => (
                <li key={`${idx}-${note.slice(0, 16)}`} className="font-mono text-[11px]">
                  • {note}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

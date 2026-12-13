import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  FastForward,
  Flag,
  Mic,
  Play,
  Plus,
  Timer,
} from 'lucide-react';
import { tryGetExerciseDefinition } from '../exercises/exerciseRegistry';
import { useAppRuntime } from '../app/AppRuntimeProvider';
import type { SquatLiveSnapshot } from '../engines/squatTypes';
import { resolveEffectiveRestSeconds } from '../engines/trainerMemoryEngine';
import { DEFAULT_REST_SECONDS } from '../engines/workoutLifecycle';
import { computeActiveSessionDurationMs } from '../features/agent/workoutContext';
import type { VoiceConnectionState } from '../features/voice/voiceTypes';
import { LiveWorkoutLayout } from '../layouts/LiveWorkoutLayout';
import { useAppStore, type AgentActivityState } from '../stores/appStore';
import type { WorkoutState } from '../types/contracts';
import { Badge, Button, Card } from '../components/ui';
import { TrainerOrb, resolveTrainerOrbState } from '../components/voice/TrainerOrb';

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface RestRecoveryViewProps {
  workout: WorkoutState;
  restTotalSeconds: number;
  restReason: string | null;
  effectiveRestSeconds: number;
  effectiveRestFromPreference: boolean;
  squatSnapshot: SquatLiveSnapshot;
  voiceStatus: VoiceConnectionState;
  agentActivity: AgentActivityState;
  actionError: string | null;
  onStartRest: () => void;
  onExtendRest: (seconds: number) => void;
  onSkipRest: () => void;
  onResumeWorkout: () => void;
  onEndWorkout: () => void;
  onConnectVoice: () => void;
  onNavigate: (path: string) => void;
}

const CIRCLE_CIRCUMFERENCE = 2 * Math.PI * 106; // ~666px matching Stitch SVG geometry

/**
 * Pure presentational Rest & Recovery screen aligned to Stitch `formos_rest_and_recovery`.
 * Displays the single authoritative timestamp-backed rest timer and personalized rest defaults.
 */
export function RestRecoveryView({
  workout,
  restTotalSeconds,
  restReason,
  effectiveRestSeconds,
  effectiveRestFromPreference,
  squatSnapshot,
  voiceStatus,
  agentActivity,
  actionError,
  onStartRest,
  onExtendRest,
  onSkipRest,
  onResumeWorkout,
  onEndWorkout,
  onConnectVoice,
  onNavigate,
}: RestRecoveryViewProps) {
  const isResting = workout.status === 'resting';
  const canStartRest = workout.status === 'active' || workout.status === 'paused';
  const totalForRing = Math.max(1, restTotalSeconds || effectiveRestSeconds);
  const progressFraction = isResting
    ? Math.max(0, Math.min(1, workout.restRemainingSeconds / totalForRing))
    : 1;
  const strokeDashoffset = CIRCLE_CIRCUMFERENCE * (1 - progressFraction);

  const orbMeta = resolveTrainerOrbState({
    voiceStatus,
    agentActivity,
    workoutStatus: workout.status,
  });

  const avgTempoLabel =
    squatSnapshot.latestTempo !== null
      ? `${(squatSnapshot.latestTempo.totalMs / 1000).toFixed(1)}s`
      : '—';

  const exerciseDef = tryGetExerciseDefinition(workout.exerciseId);
  const exerciseName = exerciseDef?.displayName ?? workout.exerciseId;
  const isTimedHold = exerciseDef?.measurementType === 'timed_hold';

  return (
    <div className="mx-auto grid w-full max-w-6xl grid-cols-1 items-center gap-10 py-4 lg:grid-cols-12">
      {/* Left 7 cols: Circular Rest Timer + Controls */}
      <section aria-label="Rest countdown" className="flex flex-col items-center gap-7 text-center lg:col-span-7">
        <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-semibold">
          <Badge tone={isResting ? 'primary' : 'neutral'}>
            {isResting ? 'Rest active' : `Workout state: ${workout.status}`}
          </Badge>
          <span className="text-on-surface-variant tabular-nums">
            {exerciseName} · Set {String(workout.currentSet).padStart(2, '0')}
          </span>
          {effectiveRestFromPreference && (
            <Badge tone="success">
              {effectiveRestSeconds}s saved preference
            </Badge>
          )}
        </div>

        {actionError && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-[14px] border border-error/40 bg-error/10 px-4 py-2.5 text-sm text-error"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{actionError}</span>
          </div>
        )}

        <div className="relative flex h-72 w-72 items-center justify-center">
          <svg viewBox="0 0 240 240" className="h-full w-full -rotate-90" aria-hidden="true">
            <circle cx="120" cy="120" r="106" stroke="#2C302C" strokeWidth="8" fill="none" />
            <circle
              cx="120"
              cy="120"
              r="106"
              stroke={isResting ? '#C7F950' : '#56D69A'}
              strokeWidth="8"
              strokeLinecap="round"
              fill="none"
              strokeDasharray={CIRCLE_CIRCUMFERENCE.toFixed(0)}
              strokeDashoffset={strokeDashoffset.toFixed(1)}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
            <span className="text-xs font-semibold text-on-surface-variant">
              {isResting ? 'Rest remaining' : 'Default rest preset'}
            </span>
            <span
              className="font-metric text-[52px] leading-[58px] font-semibold text-on-surface tabular-nums"
              data-testid="rest-countdown"
            >
              {formatCountdown(isResting ? workout.restRemainingSeconds : effectiveRestSeconds)}
            </span>
            <span className="text-xs font-semibold text-primary">
              {isResting
                ? `Next: Set ${String(workout.currentSet + 1).padStart(2, '0')}`
                : restReason ?? 'Controlled recovery'}
            </span>
          </div>
        </div>

        {/* Accessible Rest Controls */}
        <div className="flex flex-wrap items-center justify-center gap-3">
          {isResting ? (
            <>
              <Button
                variant="secondary"
                onClick={() => onExtendRest(15)}
                icon={<Plus className="h-4 w-4" aria-hidden="true" />}
              >
                +15 sec
              </Button>
              <Button
                variant="secondary"
                onClick={() => onExtendRest(30)}
                icon={<Plus className="h-4 w-4" aria-hidden="true" />}
              >
                +30 sec
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  onResumeWorkout();
                  onNavigate('/live');
                }}
                icon={<Play className="h-4 w-4" aria-hidden="true" />}
              >
                Resume workout
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  onSkipRest();
                  onNavigate('/live');
                }}
                icon={<FastForward className="h-4 w-4" aria-hidden="true" />}
              >
                Skip rest
              </Button>
            </>
          ) : (
            <>
              {canStartRest && (
                <Button
                  variant="primary"
                  onClick={onStartRest}
                  icon={<Timer className="h-4 w-4" aria-hidden="true" />}
                >
                  Start {effectiveRestSeconds}s rest
                </Button>
              )}
              <Button
                variant="secondary"
                onClick={() => onNavigate('/live')}
                icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
              >
                Back to Live Session
              </Button>
            </>
          )}

          {(isResting || canStartRest) && (
            <Button
              variant="danger"
              onClick={onEndWorkout}
              icon={<Flag className="h-4 w-4" aria-hidden="true" />}
            >
              End session
            </Button>
          )}
        </div>
      </section>

      {/* Right 5 cols: Trainer Guidance + Current/Next Set Context */}
      <aside aria-label="Trainer guidance and set transition" className="flex flex-col gap-5 lg:col-span-5">
        <Card tone="low" padding="md" className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <TrainerOrb
                voiceStatus={voiceStatus}
                agentActivity={agentActivity}
                workoutStatus={workout.status}
                size="sm"
              />
              <div>
                <p className="text-xs font-semibold text-primary">FORMOS Voice</p>
                <p className="text-[11px] text-muted">{orbMeta.label}</p>
              </div>
            </div>
            {(voiceStatus === 'disconnected' || voiceStatus === 'error') && (
              <Button
                size="sm"
                variant="secondary"
                onClick={onConnectVoice}
                icon={<Mic className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Connect
              </Button>
            )}
          </div>

          <p className="text-sm text-on-surface">
            {isResting
              ? 'Recovery timer is active and synchronized across manual and voice commands. Rep counting stays paused until you resume.'
              : 'Start a rest timer anytime during an active or paused workout, or ask Gemini Live to manage recovery.'}
          </p>

          <div className="flex flex-wrap gap-2 text-xs text-on-surface-variant">
            <span className="rounded-full border border-outline bg-surface px-3 py-1">
              &ldquo;Extend rest by 30 seconds&rdquo;
            </span>
            <span className="rounded-full border border-outline bg-surface px-3 py-1">
              &ldquo;Skip rest&rdquo;
            </span>
          </div>
        </Card>

        <Card tone="low" padding="md" className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-on-surface">
              Current set · Set {String(workout.currentSet).padStart(2, '0')}
            </span>
            <Badge tone="neutral">{workout.status}</Badge>
          </div>

          <div className="grid grid-cols-2 gap-3 tabular-nums">
            <div className="rounded-[12px] border border-outline bg-surface p-3">
              <span className="block text-[11px] text-muted">
                {isTimedHold ? 'Valid hold' : 'Completed reps'}
              </span>
              <span className="font-metric text-xl font-semibold text-on-surface">
                {isTimedHold
                  ? `${((workout.holdDurationMs ?? 0) / 1000).toFixed(1)}s / ${workout.holdTargetSeconds ?? 30}s`
                  : `${workout.completedReps} / ${workout.targetReps}`}
              </span>
            </div>
            <div className="rounded-[12px] border border-outline bg-surface p-3">
              <span className="block text-[11px] text-muted">
                {workout.exerciseId === 'bodyweight_squat' ? 'Latest tempo' : 'Exercise mode'}
              </span>
              <span className="font-metric text-xl font-semibold text-on-surface">
                {workout.exerciseId === 'bodyweight_squat'
                  ? avgTempoLabel
                  : isTimedHold
                    ? 'Timed hold'
                    : 'Repetition'}
              </span>
            </div>
          </div>
        </Card>

        <Card tone="low" padding="md" className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-primary">Up next</span>
          <h2 className="font-headline text-lg font-semibold text-on-surface">
            {exerciseName} · Set {String(workout.currentSet + (isResting ? 1 : 0)).padStart(2, '0')}
          </h2>
          <p className="text-xs text-on-surface-variant tabular-nums">
            Target: {isTimedHold ? `${workout.holdTargetSeconds ?? 30}s hold` : `${workout.targetReps} repetitions`} · Auto camera tracking
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/coaching/adaptive')}
            className="mt-2 self-start text-xs font-semibold text-primary hover:underline"
          >
            Review Adaptive Coaching →
          </button>
        </Card>
      </aside>
    </div>
  );
}

/** Connected /rest page driven exclusively by AppRuntimeProvider rest timer state. */
export function RestRecoveryPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { voice, workoutRuntime } = useAppRuntime();
  const workout = useAppStore((s) => s.workout);
  const restTotalSeconds = useAppStore((s) => s.restTotalSeconds);
  const restReason = useAppStore((s) => s.restReason);
  const squatSnapshot = useAppStore((s) => s.squatSnapshot);
  const trainerMemoryRecords = useAppStore((s) => s.trainerMemoryRecords);
  const squatSessionStartedAtMs = useAppStore((s) => s.squatSessionStartedAtMs);
  const squatSessionEndedAtMs = useAppStore((s) => s.squatSessionEndedAtMs);
  const pausedAtMs = useAppStore((s) => s.pausedAtMs);
  const pausedAccumulatedMs = useAppStore((s) => s.pausedAccumulatedMs);

  const [actionError, setActionError] = useState<string | null>(null);
  const prevStatusRef = useRef(workout.status);

  // Navigate cleanly back to Live Session when the authoritative timer completes rest → active.
  useEffect(() => {
    if (prevStatusRef.current === 'resting' && workout.status === 'active') {
      onNavigate('/live');
    }
    prevStatusRef.current = workout.status;
  }, [workout.status, onNavigate]);

  const effectiveRest = resolveEffectiveRestSeconds({
    records: trainerMemoryRecords,
    defaultSeconds: DEFAULT_REST_SECONDS,
  });

  const elapsedSec = Math.round(
    (computeActiveSessionDurationMs(
      { squatSessionStartedAtMs, squatSessionEndedAtMs, pausedAtMs, pausedAccumulatedMs },
      Date.now(),
    ) ?? 0) / 1000,
  );

  function runChecked(fn: () => { ok: boolean; message: string }) {
    const res = fn();
    setActionError(res.ok ? null : res.message);
  }

  const activeExerciseName =
    tryGetExerciseDefinition(workout.exerciseId)?.displayName ?? workout.exerciseId;

  return (
    <LiveWorkoutLayout
      badgeLabel={workout.status === 'resting' ? 'Rest interval' : `Workout · ${workout.status}`}
      sessionTitle={activeExerciseName}
      elapsedSeconds={elapsedSec}
      backLabel="Back to camera"
      backPath="/live"
      onNavigate={onNavigate}
    >
      <RestRecoveryView
        workout={workout}
        restTotalSeconds={restTotalSeconds}
        restReason={restReason}
        effectiveRestSeconds={effectiveRest.seconds}
        effectiveRestFromPreference={effectiveRest.source === 'confirmed_preference'}
        squatSnapshot={squatSnapshot}
        voiceStatus={voice.voiceStatus}
        agentActivity={voice.agentActivity}
        actionError={actionError}
        onStartRest={() => runChecked(() => workoutRuntime.startRest())}
        onExtendRest={(sec) => runChecked(() => workoutRuntime.extendRest(sec))}
        onSkipRest={() => runChecked(() => workoutRuntime.skipRest())}
        onResumeWorkout={() => runChecked(() => workoutRuntime.resumeWorkout())}
        onEndWorkout={() => {
          runChecked(() => workoutRuntime.endWorkout());
          onNavigate('/live');
        }}
        onConnectVoice={() => void voice.connect()}
        onNavigate={onNavigate}
      />
    </LiveWorkoutLayout>
  );
}

import { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Compass,
  FastForward,
  Flag,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Timer,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { useAppRuntime } from '../app/AppRuntimeProvider';
import type { CoachingDecisionEvent } from '../engines/coachingTypes';
import type { CoachingVerificationSnapshot } from '../engines/coachingVerificationTypes';
import type { ExerciseEngineSnapshot } from '../engines/exerciseEngineTypes';
import type { SquatLiveSnapshot } from '../engines/squatTypes';
import { resolveEffectiveRestSeconds } from '../engines/trainerMemoryEngine';
import { DEFAULT_REST_SECONDS } from '../engines/workoutLifecycle';
import {
  EXERCISE_CATALOGUE,
  getExerciseDefinition,
  isSupportedExerciseId,
} from '../exercises/exerciseRegistry';
import type { SupportedExerciseId } from '../exercises/exerciseTypes';
import type { AutoRecognitionSnapshot } from '../ml/autoExerciseRecognizer';
import { computeActiveSessionDurationMs } from '../features/agent/workoutContext';
import type { CameraStatus } from '../features/camera/cameraLifecycle';
import type { PoseTelemetrySnapshot } from '../features/pose/poseMetrics';
import type { VoiceConnectionState } from '../features/voice/voiceTypes';
import { LiveWorkoutLayout } from '../layouts/LiveWorkoutLayout';
import { useAppStore, type AgentActivityState, type WorkoutCompletionOutcome } from '../stores/appStore';
import type { WorkoutState } from '../types/contracts';
import { CameraViewport } from '../components/fitness/CameraViewport';
import { Exercise3DViewer } from '../components/fitness/Exercise3DViewer';
import { TrainerFeedbackPanel } from '../components/fitness/TrainerFeedbackPanel';
import {
  Badge,
  Button,
  Card,
  ConfirmationDialog,
  type BadgeTone,
} from '../components/ui';
import { TrainerOrb, resolveTrainerOrbState } from '../components/voice/TrainerOrb';

export interface LiveSessionViewProps {
  workout: WorkoutState;
  cameraStatus: CameraStatus;
  poseTelemetry: PoseTelemetrySnapshot;
  trackingConfidence: number | null;
  squatSnapshot: SquatLiveSnapshot;
  engineSnapshot?: ExerciseEngineSnapshot | null;
  autoRecognition?: AutoRecognitionSnapshot;
  lowPerformance3DMode?: boolean;
  onToggleLowPerformance3DMode?: () => void;
  pendingExerciseSwitchPrompt?: SupportedExerciseId | null;
  onConfirmExerciseSwitch?: () => void;
  onDismissExerciseSwitch?: () => void;
  onSelectExercise?: (exerciseId: SupportedExerciseId) => void;
  coachingHistory?: CoachingDecisionEvent[];
  sessionDurationSec: number;
  effectiveRestSeconds: number;
  effectiveRestFromPreference: boolean;
  coachingEnabled: boolean;
  spokenCoachingEnabled: boolean;
  coachingLatestEvent: CoachingDecisionEvent | null;
  verificationSnapshot: CoachingVerificationSnapshot;
  lastCompletionOutcome: WorkoutCompletionOutcome | null;
  voiceStatus: VoiceConnectionState;
  agentActivity: AgentActivityState;
  actionError: string | null;
  viewportNode: React.ReactNode;
  onToggleVisualCoaching: () => void;
  onToggleSpokenCoaching: () => void;
  onStartWorkout: () => void;
  onPauseWorkout: () => void;
  onResumeWorkout: () => void;
  onStartRest: () => void;
  onSkipRest: () => void;
  onEndWorkout: () => void;
  onCancelWorkout: () => void;
  onResetSession: () => void;
  onConnectVoice: () => void;
  onNavigate: (path: string) => void;
}

function getVerificationTone(state: CoachingVerificationSnapshot['state']): BadgeTone {
  switch (state) {
    case 'verified':
      return 'success';
    case 'interrupted':
    case 'cancelled':
      return 'error';
    case 'insufficient_data':
      return 'warning';
    case 'collecting_post_coaching':
    case 'awaiting_coaching_delivery':
      return 'primary';
    default:
      return 'neutral';
  }
}

function formatVerificationProgress(snap: CoachingVerificationSnapshot): string {
  switch (snap.state) {
    case 'idle':
      return 'Waiting for valid repetitions';
    case 'collecting_baseline':
      return `Collecting baseline (${snap.baselineSamples.length}/3)`;
    case 'awaiting_coaching_delivery':
      return 'Baseline ready (3/3) — waiting for eligible tempo cue';
    case 'collecting_post_coaching':
      return `Cue delivered — collecting subsequent reps (${snap.postSamples.length}/3)`;
    case 'verified':
      return `Verified: ${snap.latestResult?.outcome.replace(/_/g, ' ') ?? 'Completed'}`;
    case 'insufficient_data':
      return 'Insufficient data';
    case 'interrupted':
      return `Interrupted${snap.lastInterruptionReason ? ` (${snap.lastInterruptionReason})` : ''}`;
    case 'cancelled':
      return 'Cancelled';
  }
}

/**
 * Pure presentational distraction-free Live Workout screen aligned to Stitch `formos_live_session`.
 * Displays dominant camera + skeleton feed, large tabular rep counter, biomechanical metrics,
 * real CoachingDecisionEngine cues, CoachingVerification progress, and completion banner.
 */
export function LiveSessionView({
  workout,
  cameraStatus,
  poseTelemetry,
  trackingConfidence,
  squatSnapshot,
  engineSnapshot = null,
  autoRecognition,
  lowPerformance3DMode = false,
  onToggleLowPerformance3DMode,
  pendingExerciseSwitchPrompt = null,
  onConfirmExerciseSwitch,
  onDismissExerciseSwitch,
  onSelectExercise,
  coachingHistory = [],
  sessionDurationSec,
  effectiveRestSeconds,
  effectiveRestFromPreference,
  coachingEnabled,
  spokenCoachingEnabled,
  coachingLatestEvent,
  verificationSnapshot,
  lastCompletionOutcome,
  voiceStatus,
  agentActivity,
  actionError,
  viewportNode,
  onToggleVisualCoaching,
  onToggleSpokenCoaching,
  onStartWorkout,
  onPauseWorkout,
  onResumeWorkout,
  onStartRest,
  onSkipRest,
  onEndWorkout,
  onCancelWorkout,
  onResetSession,
  onConnectVoice,
  onNavigate,
}: LiveSessionViewProps) {
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);

  const exerciseId: SupportedExerciseId = isSupportedExerciseId(workout.exerciseId)
    ? workout.exerciseId
    : 'bodyweight_squat';
  const exerciseDef = getExerciseDefinition(exerciseId);
  const isSquat = exerciseId === 'bodyweight_squat';
  const isTimedHold = exerciseDef.measurementType === 'timed_hold';

  const isResting = workout.status === 'resting';
  const isPaused = workout.status === 'paused';
  const isActive = workout.status === 'active';
  const isEnded = workout.status === 'completed' || workout.status === 'cancelled';
  const isLockedInSession = isActive || isPaused || isResting;

  const canStart = (workout.status === 'ready' || workout.status === 'idle') && cameraStatus === 'active';
  const canPause = isActive || isResting;
  const canResume = isPaused || isResting;
  const canRest = isActive || isPaused;
  const canEnd = isActive || isPaused || isResting;

  const orbMeta = resolveTrainerOrbState({
    voiceStatus,
    agentActivity,
    workoutStatus: workout.status,
  });

  const kneeAngleDisplay =
    squatSnapshot.smoothedKneeAngleDeg !== null
      ? `${Math.round(squatSnapshot.smoothedKneeAngleDeg)}°`
      : '—';

  const avgTempoDisplay =
    squatSnapshot.latestTempo !== null
      ? `${(squatSnapshot.latestTempo.totalMs / 1000).toFixed(1)}s`
      : squatSnapshot.currentRepElapsedMs > 0
        ? `${(squatSnapshot.currentRepElapsedMs / 1000).toFixed(1)}s`
        : '—';

  const confidencePct =
    trackingConfidence !== null
      ? `${Math.round(trackingConfidence * 100)}%`
      : poseTelemetry.averageVisibility !== null
        ? `${Math.round(poseTelemetry.averageVisibility * 100)}%`
        : '—';

  const validHoldSec = Math.round(((engineSnapshot?.holdDurationMs ?? workout.holdDurationMs ?? 0) / 1000) * 10) / 10;
  const movementPhase = isSquat ? squatSnapshot.state : (engineSnapshot?.movementState ?? 'idle');
  const incompleteCount = isSquat ? squatSnapshot.incompleteReps : (engineSnapshot?.incompleteReps ?? 0);
  const measurementEntries = isSquat
    ? []
    : Object.entries(engineSnapshot?.measurements ?? {}).slice(0, 4);

  const suggestedExercisePrompt =
    pendingExerciseSwitchPrompt ??
    (autoRecognition?.stableSuggestedExercise &&
    autoRecognition.stableSuggestedExercise !== exerciseId &&
    isLockedInSession
      ? autoRecognition.stableSuggestedExercise
      : null);

  return (
    <div className="flex flex-col gap-6">
      {suggestedExercisePrompt && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/40 bg-primary/10 px-4 py-3 text-xs"
        >
          <span className="font-medium text-on-surface">
            Detected / requested switch to <strong>{getExerciseDefinition(suggestedExercisePrompt).displayName}</strong> while a session is in progress. Confirm to switch cleanly (current progress stays separate).
          </span>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="primary"
              onClick={() =>
                onConfirmExerciseSwitch
                  ? onConfirmExerciseSwitch()
                  : onSelectExercise?.(suggestedExercisePrompt)
              }
            >
              Confirm Switch
            </Button>
            {onDismissExerciseSwitch && (
              <Button size="sm" variant="secondary" onClick={onDismissExerciseSwitch}>
                Keep Current
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Main Split Area: ~62% Camera Viewport + ~38% Animated 3D Reference Trainer */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <section aria-label="Live webcam and workout controls" className="flex flex-col gap-5 lg:col-span-7">
          {actionError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-[14px] border border-error/40 bg-error/10 px-4 py-3 text-sm text-error"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{actionError}</span>
            </div>
          )}

          {viewportNode}

          {/* Manual exercise switcher (locked safely when session is active) + ML model availability */}
          <Card tone="low" padding="sm" className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="live-exercise-select" className="font-semibold text-muted">
                Exercise:
              </label>
              <select
                id="live-exercise-select"
                value={exerciseId}
                disabled={isLockedInSession || !onSelectExercise}
                onChange={(e) => onSelectExercise?.(e.target.value as SupportedExerciseId)}
                className="rounded-lg border border-outline bg-surface px-2.5 py-1 text-xs font-semibold text-on-surface disabled:opacity-60"
              >
                {EXERCISE_CATALOGUE.map((ex) => (
                  <option key={ex.exerciseId} value={ex.exerciseId}>
                    {ex.displayName} ({ex.measurementType === 'timed_hold' ? 'Hold' : 'Reps'})
                  </option>
                ))}
              </select>
              {isLockedInSession && <Badge tone="warning">Locked mid-set</Badge>}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-muted">
              <span>Camera: {exerciseDef.recommendedCameraOrientation.replace(/_/g, ' ')}</span>
              {autoRecognition && (
                <Badge tone={autoRecognition.modelStatus === 'ready' ? 'success' : 'neutral'}>
                  {autoRecognition.modelStatus === 'ready'
                    ? `Classifier: ${autoRecognition.detectedLabel ?? 'watching'}`
                    : 'Manual selection (no ML artifact)'}
                </Badge>
              )}
            </div>
          </Card>

          {/* Active Rest Notice linking cleanly to /rest */}
          {isResting && (
            <Card tone="default" padding="sm" className="flex flex-wrap items-center justify-between gap-3 border-primary/40">
              <div className="flex items-center gap-2.5 text-sm">
                <Timer className="h-4 w-4 text-primary" aria-hidden="true" />
                <span className="font-semibold text-on-surface tabular-nums">
                  Resting · {workout.restRemainingSeconds}s remaining
                </span>
                <span className="text-xs text-on-surface-variant">
                  Counting paused cleanly during rest
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="primary" onClick={() => onNavigate('/rest')}>
                  Open Rest Timer
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={onSkipRest}
                  icon={<FastForward className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Skip Rest
                </Button>
              </div>
            </Card>
          )}

          {/* Accessible Workout Control Bar */}
          <Card tone="low" padding="sm" className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {canStart && (
                <Button
                  variant="primary"
                  onClick={onStartWorkout}
                  icon={<Play className="h-4 w-4" aria-hidden="true" />}
                >
                  Start Workout
                </Button>
              )}

              {canPause && (
                <Button
                  variant="secondary"
                  onClick={onPauseWorkout}
                  icon={<Pause className="h-4 w-4" aria-hidden="true" />}
                >
                  Pause
                </Button>
              )}

              {canResume && (
                <Button
                  variant="primary"
                  onClick={onResumeWorkout}
                  icon={<Play className="h-4 w-4" aria-hidden="true" />}
                >
                  Resume
                </Button>
              )}

              {canRest && !isResting && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    onStartRest();
                    onNavigate('/rest');
                  }}
                  icon={<Timer className="h-4 w-4" aria-hidden="true" />}
                >
                  Rest {effectiveRestSeconds}s{effectiveRestFromPreference ? ' (pref)' : ''}
                </Button>
              )}

              <Button
                variant="ghost"
                size="sm"
                onClick={() => onNavigate('/coaching/adaptive')}
                icon={<Compass className="h-4 w-4" aria-hidden="true" />}
              >
                Adaptive Target
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canEnd && (
                <>
                  <Button
                    variant="success"
                    size="sm"
                    onClick={onEndWorkout}
                    icon={<Flag className="h-3.5 w-3.5" aria-hidden="true" />}
                  >
                    End &amp; Save
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => setConfirmCancelOpen(true)}
                    icon={<XCircle className="h-3.5 w-3.5" aria-hidden="true" />}
                  >
                    Cancel
                  </Button>
                </>
              )}

              {isEnded && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={onResetSession}
                  icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  New Session
                </Button>
              )}
            </div>
          </Card>

          {/* Completion Outcome Summary */}
          {lastCompletionOutcome && (
            <Card tone="default" padding="md" className="border-success/40">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-headline text-base font-semibold text-on-surface">
                        Workout session finalized
                      </h2>
                      <Badge tone={lastCompletionOutcome.status === 'completed' ? 'success' : 'warning'}>
                        {lastCompletionOutcome.status.toUpperCase()}
                      </Badge>
                      {lastCompletionOutcome.persisted && (
                        <Badge tone="neutral">Persisted to localStorage</Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-on-surface-variant tabular-nums">
                      {isTimedHold
                        ? `Recorded ${validHoldSec}s aligned hold (target ${workout.holdTargetSeconds ?? 30}s)`
                        : `Recorded ${lastCompletionOutcome.validReps} valid repetition${lastCompletionOutcome.validReps === 1 ? '' : 's'} (target ${lastCompletionOutcome.targetReps})`}{' '}
                      · Duration {sessionDurationSec}s
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() =>
                      onNavigate(
                        `/report?sessionId=${encodeURIComponent(lastCompletionOutcome.sessionId)}`,
                      )
                    }
                  >
                    View Full Report
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onNavigate('/coaching/verification')}
                  >
                    View Verification
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onNavigate('/overview')}
                  >
                    Overview
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </section>

        {/* Right ~38% Column: Adjacent Interactive 3D Reference Trainer + Live Telemetry */}
        <aside aria-label="3D reference and live metrics" className="flex flex-col gap-5 lg:col-span-5">
          <Exercise3DViewer
            exerciseId={exerciseId}
            lowPerformanceMode={lowPerformance3DMode}
            onToggleLowPerformanceMode={onToggleLowPerformance3DMode}
          />

          <Card tone="low" padding="md" className="flex flex-col gap-5">
            <div className="flex items-center justify-between">
              <Badge tone="primary">{exerciseDef.displayName}</Badge>
              <span className="text-xs font-semibold text-on-surface-variant tabular-nums">
                Set {String(workout.currentSet).padStart(2, '0')} · {workout.status}
              </span>
            </div>

            <div className="border-y border-outline-variant py-4">
              <span className="block text-xs font-semibold text-muted">
                {isTimedHold ? 'Valid aligned hold duration' : 'Valid repetitions'}
              </span>
              <div className="mt-1 flex items-baseline gap-2 tabular-nums">
                <span className="font-metric text-[52px] leading-[56px] font-semibold tracking-tight text-primary">
                  {isTimedHold ? `${validHoldSec}s` : String(workout.completedReps).padStart(2, '0')}
                </span>
                <span className="font-metric text-2xl font-medium text-on-surface-variant">
                  / {isTimedHold ? `${workout.holdTargetSeconds ?? 30}s` : workout.targetReps}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted">
                Phase: <span className="font-semibold text-on-surface">{movementPhase}</span> ·{' '}
                {isTimedHold ? (
                  <span>Confidence: {confidencePct}</span>
                ) : (
                  <>
                    Incomplete attempts: <span className="tabular-nums">{incompleteCount}</span>
                  </>
                )}
              </p>
            </div>

            {isSquat ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-[12px] border border-outline bg-surface p-3.5">
                  <span className="block text-[11px] font-semibold text-muted">Knee angle</span>
                  <span className="mt-0.5 block font-metric text-2xl font-semibold text-on-surface tabular-nums">
                    {kneeAngleDisplay}
                  </span>
                </div>
                <div className="rounded-[12px] border border-outline bg-surface p-3.5">
                  <span className="block text-[11px] font-semibold text-muted">Tempo</span>
                  <span className="mt-0.5 block font-metric text-2xl font-semibold text-on-surface tabular-nums">
                    {avgTempoDisplay}
                  </span>
                </div>
                <div className="rounded-[12px] border border-outline bg-surface p-3.5">
                  <span className="block text-[11px] font-semibold text-muted">Confidence</span>
                  <span className="mt-0.5 block text-sm font-semibold text-success tabular-nums">
                    {confidencePct}
                  </span>
                </div>
                <div className="rounded-[12px] border border-outline bg-surface p-3.5">
                  <span className="block text-[11px] font-semibold text-muted">Squat depth</span>
                  <span className="mt-0.5 block text-sm font-semibold text-on-surface">
                    {squatSnapshot.currentDepth ?? '—'}
                  </span>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-[12px] border border-outline bg-surface p-3.5">
                  <span className="block text-[11px] font-semibold text-muted">Confidence</span>
                  <span className="mt-0.5 block text-sm font-semibold text-success tabular-nums">
                    {confidencePct}
                  </span>
                </div>
                {measurementEntries.map(([k, val]) => (
                  <div key={k} className="rounded-[12px] border border-outline bg-surface p-3.5">
                    <span className="block truncate text-[11px] font-semibold text-muted">
                      {k.replace(/([A-Z])/g, ' $1').trim()}
                    </span>
                    <span className="mt-0.5 block font-metric text-lg font-semibold text-on-surface tabular-nums">
                      {val !== null ? String(val) : '—'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Compact Orb & Spoken Toggle Card */}
          <Card tone="low" padding="md" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <TrainerOrb
                  voiceStatus={voiceStatus}
                  agentActivity={agentActivity}
                  workoutStatus={workout.status}
                  size="sm"
                />
                <div>
                  <p className="text-xs font-semibold text-primary">FORMOS Coach</p>
                  <p className="text-[11px] text-muted">{orbMeta.label}</p>
                </div>
              </div>

              {voiceStatus === 'disconnected' || voiceStatus === 'error' ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={onConnectVoice}
                  icon={<Mic className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Connect
                </Button>
              ) : (
                <Badge tone="success">Voice active</Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-outline-variant pt-2.5">
              <Button size="sm" variant="ghost" onClick={onToggleVisualCoaching}>
                Visual cues: {coachingEnabled ? 'On' : 'Off'}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={onToggleSpokenCoaching}
                icon={
                  spokenCoachingEnabled ? (
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                  )
                }
              >
                Spoken: {spokenCoachingEnabled ? 'On' : 'Off'}
              </Button>
            </div>
          </Card>
        </aside>
      </div>

      {/* Below Main Split: TrainerFeedbackPanel Timeline & Verification Strip */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <TrainerFeedbackPanel
            latestEvent={coachingLatestEvent}
            history={coachingHistory}
            spokenCoachingEnabled={spokenCoachingEnabled}
            currentExerciseId={exerciseId}
          />
        </div>

        <Card tone="low" padding="md" className="flex flex-col justify-between gap-3 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-primary" aria-hidden="true" />
              <span className="text-xs font-semibold text-on-surface">
                Coaching verification · Observe → Coach → Measure → Verify
              </span>
            </div>
            <div className="flex items-center gap-2">
              {!isTimedHold ? (
                <Badge tone={getVerificationTone(verificationSnapshot.state)}>
                  {formatVerificationProgress(verificationSnapshot)}
                </Badge>
              ) : (
                <Badge tone="neutral">N/A for timed holds</Badge>
              )}
              <button
                type="button"
                onClick={() => onNavigate('/coaching/verification')}
                className="text-xs font-semibold text-primary hover:underline"
              >
                Details →
              </button>
            </div>
          </div>

          {!isTimedHold && verificationSnapshot.latestResult ? (
            <p className="text-xs text-on-surface-variant">
              Latest check: {verificationSnapshot.latestResult.explanation}
            </p>
          ) : (
            <p className="text-xs text-on-surface-variant">
              {isTimedHold
                ? 'Tempo verification measures repetition cadence variability; static plank holds use valid alignment hold timing instead.'
                : 'Collects 3 baseline and 3 post-coaching repetitions on comparable sets.'}
            </p>
          )}
        </Card>
      </div>

      <ConfirmationDialog
        open={confirmCancelOpen}
        title="Cancel current workout?"
        message="Cancelling ends this session immediately and classifies it as cancelled in history."
        confirmLabel="Cancel workout"
        cancelLabel="Keep training"
        destructive
        onConfirm={() => {
          setConfirmCancelOpen(false);
          onCancelWorkout();
        }}
        onCancel={() => setConfirmCancelOpen(false)}
      />
    </div>
  );
}

/** Connected /live distraction-free page owning live camera, 3D reference & multi-exercise actions. */
export function LiveSessionPage({
  requestedExerciseId,
  onNavigate,
}: {
  requestedExerciseId?: string;
  onNavigate: (path: string) => void;
}) {
  const { voice, camera, workoutRuntime } = useAppRuntime();
  const workout = useAppStore((s) => s.workout);
  const poseTelemetry = useAppStore((s) => s.poseTelemetry);
  const trackingConfidence = useAppStore((s) => s.trackingConfidence);
  const squatSnapshot = useAppStore((s) => s.squatSnapshot);
  const engineSnapshot = useAppStore((s) => s.engineSnapshot);
  const autoRecognition = useAppStore((s) => s.autoRecognition);
  const lowPerformance3DMode = useAppStore((s) => s.lowPerformance3DMode);
  const setLowPerformance3DMode = useAppStore((s) => s.setLowPerformance3DMode);
  const selectExercise = useAppStore((s) => s.selectExercise);
  const squatSessionStartedAtMs = useAppStore((s) => s.squatSessionStartedAtMs);
  const squatSessionEndedAtMs = useAppStore((s) => s.squatSessionEndedAtMs);
  const pausedAtMs = useAppStore((s) => s.pausedAtMs);
  const pausedAccumulatedMs = useAppStore((s) => s.pausedAccumulatedMs);
  const trainerMemoryRecords = useAppStore((s) => s.trainerMemoryRecords);
  const coachingEnabled = useAppStore((s) => s.coachingEnabled);
  const spokenCoachingEnabled = useAppStore((s) => s.spokenCoachingEnabled);
  const coachingLatestEvent = useAppStore((s) => s.coachingLatestEvent);
  const coachingHistory = useAppStore((s) => s.coachingHistory);
  const verificationSnapshot = useAppStore((s) => s.verificationSnapshot);
  const lastCompletionOutcome = useAppStore((s) => s.lastCompletionOutcome);
  const setCoachingEnabled = useAppStore((s) => s.setCoachingEnabled);
  const setSpokenCoachingEnabled = useAppStore((s) => s.setSpokenCoachingEnabled);

  const [nowTickMs, setNowTickMs] = useState(() => Date.now());
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingSwitchId, setPendingSwitchId] = useState<SupportedExerciseId | null>(null);

  // Sync validated `?exercise=...` query parameter safely without interrupting active sessions.
  useEffect(() => {
    if (!requestedExerciseId || !isSupportedExerciseId(requestedExerciseId)) {
      return;
    }
    if (requestedExerciseId === workout.exerciseId) {
      setPendingSwitchId(null);
      return;
    }
    const isLocked =
      workout.status === 'active' ||
      workout.status === 'paused' ||
      workout.status === 'resting';
    if (isLocked) {
      setPendingSwitchId(requestedExerciseId);
    } else {
      selectExercise(requestedExerciseId);
      setPendingSwitchId(null);
    }
  }, [requestedExerciseId, selectExercise, workout.exerciseId, workout.status]);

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

  const elapsedSec = Math.round(
    (computeActiveSessionDurationMs(
      { squatSessionStartedAtMs, squatSessionEndedAtMs, pausedAtMs, pausedAccumulatedMs },
      nowTickMs,
    ) ?? 0) / 1000,
  );

  const effectiveRest = resolveEffectiveRestSeconds({
    records: trainerMemoryRecords,
    defaultSeconds: DEFAULT_REST_SECONDS,
  });

  function runChecked(fn: () => { ok: boolean; message: string }) {
    const res = fn();
    setActionError(res.ok ? null : res.message);
  }

  const activeDef = isSupportedExerciseId(workout.exerciseId)
    ? getExerciseDefinition(workout.exerciseId)
    : getExerciseDefinition('bodyweight_squat');

  return (
    <LiveWorkoutLayout
      badgeLabel={workout.status === 'active' ? 'Live session' : `Workout · ${workout.status}`}
      sessionTitle={activeDef.displayName}
      elapsedSeconds={elapsedSec}
      backLabel="Exit to Overview"
      backPath="/overview"
      onNavigate={onNavigate}
    >
      <LiveSessionView
        workout={workout}
        cameraStatus={camera.cameraStatus}
        poseTelemetry={poseTelemetry}
        trackingConfidence={trackingConfidence}
        squatSnapshot={squatSnapshot}
        engineSnapshot={engineSnapshot}
        autoRecognition={autoRecognition}
        lowPerformance3DMode={lowPerformance3DMode}
        onToggleLowPerformance3DMode={() => setLowPerformance3DMode(!lowPerformance3DMode)}
        pendingExerciseSwitchPrompt={pendingSwitchId}
        onConfirmExerciseSwitch={() => {
          const next = pendingSwitchId ?? autoRecognition.stableSuggestedExercise;
          if (next) {
            selectExercise(next, true);
          }
          setPendingSwitchId(null);
        }}
        onDismissExerciseSwitch={() => setPendingSwitchId(null)}
        onSelectExercise={(id) => selectExercise(id, false)}
        coachingHistory={coachingHistory}
        sessionDurationSec={elapsedSec}
        effectiveRestSeconds={effectiveRest.seconds}
        effectiveRestFromPreference={effectiveRest.source === 'confirmed_preference'}
        coachingEnabled={coachingEnabled}
        spokenCoachingEnabled={spokenCoachingEnabled}
        coachingLatestEvent={coachingLatestEvent}
        verificationSnapshot={verificationSnapshot}
        lastCompletionOutcome={lastCompletionOutcome}
        voiceStatus={voice.voiceStatus}
        agentActivity={voice.agentActivity}
        actionError={actionError}
        viewportNode={<CameraViewport />}
        onToggleVisualCoaching={() => setCoachingEnabled(!coachingEnabled)}
        onToggleSpokenCoaching={() => setSpokenCoachingEnabled(!spokenCoachingEnabled)}
        onStartWorkout={() => runChecked(() => workoutRuntime.startWorkout())}
        onPauseWorkout={() => runChecked(() => workoutRuntime.pauseWorkout())}
        onResumeWorkout={() => runChecked(() => workoutRuntime.resumeWorkout())}
        onStartRest={() => runChecked(() => workoutRuntime.startRest())}
        onSkipRest={() => runChecked(() => workoutRuntime.skipRest())}
        onEndWorkout={() => runChecked(() => workoutRuntime.endWorkout())}
        onCancelWorkout={() => runChecked(() => workoutRuntime.cancelWorkout())}
        onResetSession={() => {
          setActionError(null);
          workoutRuntime.resetSession();
        }}
        onConnectVoice={() => void voice.connect()}
        onNavigate={onNavigate}
      />
    </LiveWorkoutLayout>
  );
}

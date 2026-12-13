import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Award,
  Brain,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Dumbbell,
  Mic,
  Pause,
  PhoneOff,
  Play,
  RefreshCw,
  Square,
  Terminal,
  X,
} from 'lucide-react';
import type {
  RecommendationCategory,
  RecommendationStatus,
  StoredRecommendationRecord,
  WorkoutRecommendation,
} from '../../server/recommendationTypes';
import type { CoachingVerificationResult } from '../engines/coachingVerificationTypes';
import {
  formatPreferenceValue,
  getConfirmedPreferences,
  MEMORY_CATEGORY_LABELS,
  resolveEffectiveRestSeconds,
} from '../engines/trainerMemoryEngine';
import type { TrainerMemoryRecord } from '../engines/trainerMemoryTypes';
import { DEFAULT_REST_SECONDS } from '../engines/workoutLifecycle';
import { tryGetExerciseDefinition } from '../exercises/exerciseRegistry';
import { useAppRuntime } from '../app/AppRuntimeProvider';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  MetricCard,
  type BadgeTone,
} from '../components/ui';
import { TrainerOrb, resolveTrainerOrbState } from '../components/voice/TrainerOrb';
import type { CameraStatus } from '../features/camera/cameraLifecycle';
import {
  approveRecommendationInUI,
  classifyTrainingProfileError,
  dismissRecommendationInUI,
  fetchTrainingProfile,
  reconcileRecommendationWithStorage,
  type ClassifiedApiError,
} from '../features/profile/trainingProfileClient';
import type {
  VoiceConnectionState,
  VoiceTranscriptEntry,
} from '../features/voice/voiceTypes';
import { defaultRecommendationStorage } from '../services/recommendationStorage';
import {
  computePersonalRecord,
  defaultWorkoutStorage,
  type PersonalRecordResult,
  type StoredWorkoutSession,
} from '../services/workoutStorage';
import { useAppStore, type AgentActivityState } from '../stores/appStore';
import type { WorkoutState } from '../types/contracts';

function getNeutralGreeting(hour: number): string {
  if (hour < 12) return 'Good morning.';
  if (hour < 18) return 'Good afternoon.';
  return 'Good evening.';
}

function formatTotalDuration(totalSec: number): string {
  if (totalSec <= 0) return '0m';
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = Math.round(totalSec % 60);
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function formatSessionDate(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getSessionStatusTone(status: StoredWorkoutSession['status']): BadgeTone {
  switch (status) {
    case 'completed':
      return 'success';
    case 'incomplete':
      return 'warning';
    case 'cancelled':
      return 'error';
  }
}

function getRecStatusTone(status: RecommendationStatus): BadgeTone {
  switch (status) {
    case 'approved':
      return 'success';
    case 'pending_approval':
      return 'primary';
    case 'dismissed':
      return 'warning';
    case 'superseded':
      return 'neutral';
  }
}

function formatRecCategory(category: RecommendationCategory): string {
  switch (category) {
    case 'progression':
      return 'Progression';
    case 'maintenance':
      return 'Maintenance';
    case 'reduced_target':
      return 'Reduced target';
    case 'recovery_consideration':
      return 'Recovery note';
    case 'beginner_starting_point':
      return 'Starting point';
    case 'insufficient_data':
      return 'Insufficient data';
  }
}

function formatVerificationOutcome(outcome: CoachingVerificationResult['outcome']): {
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

export interface OverviewViewProps {
  dateLabel: string;
  greeting: string;
  workout: WorkoutState;
  cameraStatus: CameraStatus;
  voiceStatus: VoiceConnectionState;
  agentActivity: AgentActivityState;
  latestTranscript: VoiceTranscriptEntry | null;
  sessions: StoredWorkoutSession[];
  personalRecords: PersonalRecordResult[];
  latestRecommendation: StoredRecommendationRecord | WorkoutRecommendation | null;
  recommendationError: string | null;
  trainerMemoryRecords: TrainerMemoryRecord[];
  latestVerification: CoachingVerificationResult | null;
  backendError: string | null;
  backendErrorInfo?: ClassifiedApiError | null;
  onConnectVoice: () => void;
  onDisconnectVoice: () => void;
  onReconnectVoice: () => void;
  onStartCamera: () => void;
  onStartWorkout: () => void;
  onPauseWorkout: () => void;
  onResumeWorkout: () => void;
  onEndWorkout: () => void;
  onApproveRecommendation: () => void;
  onDismissRecommendation: () => void;
  onOpenDiagnostics: () => void;
  onNavigate: (path: string) => void;
}

/**
 * Pure presentational Overview dashboard aligned to Stitch `formos_overview_home_dashboard`.
 * Bound strictly to real application state and persisted storage records.
 */
export function OverviewView({
  dateLabel,
  greeting,
  workout,
  cameraStatus,
  voiceStatus,
  agentActivity,
  latestTranscript,
  sessions,
  personalRecords,
  latestRecommendation,
  recommendationError,
  trainerMemoryRecords,
  latestVerification,
  backendError,
  backendErrorInfo,
  onConnectVoice,
  onDisconnectVoice,
  onReconnectVoice,
  onStartCamera,
  onStartWorkout,
  onPauseWorkout,
  onResumeWorkout,
  onEndWorkout,
  onApproveRecommendation,
  onDismissRecommendation,
  onOpenDiagnostics,
  onNavigate,
}: OverviewViewProps) {
  const completedSessions = sessions.filter((s) => s.status === 'completed');
  const incompleteCount = sessions.filter((s) => s.status === 'incomplete').length;
  const cancelledCount = sessions.filter((s) => s.status === 'cancelled').length;

  const totalValidReps = completedSessions.reduce((acc, s) => acc + s.validReps, 0);
  const totalDurationSec = completedSessions.reduce((acc, s) => acc + s.durationSec, 0);

  const maxRepPr = personalRecords.find((r) => r.metric === 'max_repetitions');
  const confirmedPreferences = getConfirmedPreferences(trainerMemoryRecords);
  const effectiveRest = resolveEffectiveRestSeconds({
    records: trainerMemoryRecords,
    defaultSeconds: DEFAULT_REST_SECONDS,
  });

  const orbState = resolveTrainerOrbState({
    voiceStatus,
    agentActivity,
    workoutStatus: workout.status,
  });

  const isVoiceBusy =
    voiceStatus === 'requesting_permission' ||
    voiceStatus === 'connecting' ||
    voiceStatus === 'reconnecting';
  const isVoiceConnected =
    voiceStatus === 'connected' || voiceStatus === 'listening' || voiceStatus === 'speaking';
  const canConnectVoice = voiceStatus === 'disconnected' || voiceStatus === 'error';

  const latestAssistantLine =
    latestTranscript && latestTranscript.role === 'assistant'
      ? latestTranscript.text
      : null;

  const verificationMeta = latestVerification
    ? formatVerificationOutcome(latestVerification.outcome)
    : null;

  const isTargetLocked = workout.status === 'active';

  const resolvedBackendError =
    backendErrorInfo ?? (backendError ? classifyTrainingProfileError(backendError, 'overview') : null);
  const currentExerciseDef = tryGetExerciseDefinition(workout.exerciseId);
  const currentExerciseName = currentExerciseDef?.displayName ?? workout.exerciseId;
  const isCurrentTimedHold = currentExerciseDef?.measurementType === 'timed_hold';

  return (
    <div className="flex flex-col gap-8">
      {/* Studio Header */}
      <header className="flex flex-col justify-between gap-5 border-b border-outline pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wide text-on-surface-variant">
            {dateLabel}
          </p>
          <h1 className="mt-1 font-display text-[36px] leading-[42px] font-medium tracking-tight text-on-surface lg:text-[44px] lg:leading-[50px]">
            {greeting}
          </h1>
          <p className="mt-1.5 text-base text-on-surface-variant">
            Your form. Your progress. Your trainer.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Badge
            tone={isVoiceConnected ? 'success' : voiceStatus === 'error' ? 'error' : 'neutral'}
            dot
            pulseDot={isVoiceConnected}
          >
            {isVoiceConnected
              ? 'Trainer connected'
              : voiceStatus === 'error'
                ? 'Trainer error'
                : 'Trainer offline'}
          </Badge>
          <Badge tone={cameraStatus === 'active' ? 'primary' : 'neutral'} dot>
            {cameraStatus === 'active' ? 'Vision ready' : 'Camera inactive'}
          </Badge>
        </div>
      </header>

      {resolvedBackendError && (
        <ErrorState
          title={resolvedBackendError.title}
          message={`${resolvedBackendError.message} Local workout history and trainer memory remain readable.`}
        />
      )}

      {/* Primary AI Trainer Conversational Focus Card */}
      <Card tone="low" padding="lg" className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
        <div className="flex flex-col items-center justify-center gap-4 lg:col-span-5">
          <TrainerOrb
            voiceStatus={voiceStatus}
            agentActivity={agentActivity}
            workoutStatus={workout.status}
            size="lg"
          />
          <div className="flex items-center gap-2 text-xs font-semibold">
            <span
              className={
                orbState.state === 'error'
                  ? 'text-error'
                  : orbState.state === 'disconnected'
                    ? 'text-muted'
                    : 'text-primary'
              }
            >
              {orbState.label}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-5 lg:col-span-7">
          <div>
            <h2 className="font-headline text-[28px] leading-[34px] font-medium tracking-tight text-on-surface lg:text-[32px] lg:leading-[38px]">
              {latestAssistantLine
                ? `“${latestAssistantLine}”`
                : '“What are we training today?”'}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-on-surface-variant">
              Connect Gemini Live voice to start or pause tracked workouts across 10 exercises,
              inspect recommendations, and store training preferences with explicit confirmation.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {canConnectVoice && (
              <Button
                variant="primary"
                loading={isVoiceBusy}
                onClick={onConnectVoice}
                icon={<Mic className="h-4 w-4" aria-hidden="true" />}
              >
                {voiceStatus === 'error' ? 'Reconnect Voice' : 'Connect Gemini Live'}
              </Button>
            )}

            {(isVoiceConnected || isVoiceBusy) && (
              <Button
                variant="danger"
                onClick={onDisconnectVoice}
                icon={<PhoneOff className="h-4 w-4" aria-hidden="true" />}
              >
                Disconnect Voice
              </Button>
            )}

            {(isVoiceConnected || voiceStatus === 'error') && (
              <Button
                variant="secondary"
                onClick={onReconnectVoice}
                icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
              >
                Reconnect
              </Button>
            )}

            <Button
              variant="secondary"
              onClick={() => onNavigate('/trainer')}
              icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            >
              Open AI Trainer
            </Button>

            <Button
              variant="ghost"
              onClick={onOpenDiagnostics}
              icon={<Terminal className="h-4 w-4" aria-hidden="true" />}
            >
              Diagnostics Lab
            </Button>
          </div>

          <div className="border-t border-outline-variant pt-4">
            <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">
              Supported spoken voice commands (when connected)
            </p>
            <div className="mt-2 flex flex-wrap gap-2 text-xs text-on-surface-variant">
              <span className="rounded-full border border-outline bg-surface px-3 py-1">
                &ldquo;Start a workout&rdquo;
              </span>
              <span className="rounded-full border border-outline bg-surface px-3 py-1">
                &ldquo;Switch exercise to push-up&rdquo;
              </span>
              <span className="rounded-full border border-outline bg-surface px-3 py-1">
                &ldquo;Remember that I prefer 60 seconds of rest&rdquo;
              </span>
              <span className="rounded-full border border-outline bg-surface px-3 py-1">
                &ldquo;What is my latest recommendation?&rdquo;
              </span>
            </div>
          </div>
        </div>
      </Card>

      {/* Supported Squat Session & Trainer Remembers Row */}
      <section className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        <Card tone="low" padding="md" className="flex flex-col justify-between gap-5 lg:col-span-7">
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
                <Dumbbell className="h-3.5 w-3.5" aria-hidden="true" />
                Active exercise · Multi-exercise vision tracking
              </span>
              <Badge tone="primary">10 tracked exercises</Badge>
            </div>

            <div>
              <h2 className="font-headline text-[24px] leading-[30px] font-semibold text-on-surface">
                {currentExerciseName}
              </h2>
              <p className="mt-1 text-sm text-on-surface-variant tabular-nums">
                Target: {isCurrentTimedHold ? `${workout.holdTargetSeconds ?? 30}s hold` : `${workout.targetReps} reps`} · Rest default: {effectiveRest.seconds}s
                {effectiveRest.source === 'confirmed_preference' ? ' (saved preference)' : ''} ·
                State: <span className="font-semibold text-on-surface">{workout.status}</span>
              </p>
            </div>

            {/* Latest Adaptive Recommendation */}
            <div className="rounded-[16px] border border-outline bg-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface">
                  <Compass className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Latest recommendation
                </span>
                {latestRecommendation && (
                  <Badge tone={getRecStatusTone(latestRecommendation.recommendationStatus)}>
                    {latestRecommendation.recommendationStatus.replace(/_/g, ' ')}
                  </Badge>
                )}
              </div>

              {recommendationError && (
                <p className="mt-2 text-xs text-error" role="alert">
                  {recommendationError}
                </p>
              )}

              {!latestRecommendation ? (
                <p className="mt-2 text-xs text-on-surface-variant">
                  No deterministic target recommendation generated yet. Complete a tracked workout
                  to analyze performance.
                </p>
              ) : (
                <div className="mt-2 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge tone="neutral">
                      {formatRecCategory(latestRecommendation.recommendationCategory)}
                    </Badge>
                    <span className="font-semibold text-on-surface tabular-nums">
                      Suggested target: {latestRecommendation.suggestedRepTarget} reps
                    </span>
                    <span className="text-muted">
                      Confidence: {latestRecommendation.confidence}
                    </span>
                  </div>
                  <p className="text-xs text-on-surface-variant">
                    {latestRecommendation.rationale}
                  </p>
                  {latestRecommendation.recommendationStatus === 'pending_approval' && (
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={isTargetLocked}
                        onClick={onApproveRecommendation}
                        icon={<Check className="h-3.5 w-3.5" aria-hidden="true" />}
                      >
                        Approve target
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={onDismissRecommendation}
                        icon={<X className="h-3.5 w-3.5" aria-hidden="true" />}
                      >
                        Dismiss
                      </Button>
                      {isTargetLocked && (
                        <span className="text-[11px] text-warning">
                          WORKOUT_ACTIVE_TARGET_LOCKED: Pause or end workout first.
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-outline-variant pt-4">
            {cameraStatus !== 'active' && (
              <Button
                variant="primary"
                onClick={onStartCamera}
                icon={<Camera className="h-4 w-4" aria-hidden="true" />}
              >
                Enable Camera
              </Button>
            )}

            {cameraStatus === 'active' &&
              (workout.status === 'ready' || workout.status === 'idle') && (
                <Button
                  variant="primary"
                  onClick={onStartWorkout}
                  icon={<Play className="h-4 w-4" aria-hidden="true" />}
                >
                  Start Workout
                </Button>
              )}

            {workout.status === 'active' && (
              <Button
                variant="secondary"
                onClick={onPauseWorkout}
                icon={<Pause className="h-4 w-4" aria-hidden="true" />}
              >
                Pause ({workout.completedReps}/{workout.targetReps})
              </Button>
            )}

            {(workout.status === 'paused' || workout.status === 'resting') && (
              <Button
                variant="primary"
                onClick={onResumeWorkout}
                icon={<Play className="h-4 w-4" aria-hidden="true" />}
              >
                Resume Workout
              </Button>
            )}

            {(workout.status === 'active' ||
              workout.status === 'paused' ||
              workout.status === 'resting') && (
              <Button
                variant="danger"
                onClick={onEndWorkout}
                icon={<Square className="h-4 w-4" aria-hidden="true" />}
              >
                End Workout
              </Button>
            )}

            <Button
              variant="ghost"
              onClick={() => onNavigate('/live')}
              icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            >
              Open Live Session
            </Button>
            <Button
              variant="ghost"
              onClick={() => onNavigate('/coaching/adaptive')}
            >
              Adaptive Coaching
            </Button>
          </div>
        </Card>

        {/* Trainer Memory Preview (Confirmed preferences only) */}
        <Card tone="low" padding="md" className="flex flex-col justify-between gap-4 lg:col-span-5">
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
                <Brain className="h-4 w-4" aria-hidden="true" />
                Trainer remembers
              </span>
              <Badge tone="neutral">Confirmed only</Badge>
            </div>

            {confirmedPreferences.length === 0 ? (
              <EmptyState
                title="No preferences saved yet"
                description="Tell FORMOS your preferred rest duration, fitness goal, or coaching style and confirm to save."
              />
            ) : (
              <ul className="flex flex-col gap-2.5">
                {confirmedPreferences.slice(0, 5).map((pref) => (
                  <li
                    key={pref.id}
                    className="flex items-center justify-between gap-3 rounded-[12px] border border-outline bg-surface px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-on-surface">
                        {MEMORY_CATEGORY_LABELS[pref.category]}
                      </p>
                      <p className="text-[11px] text-muted">Confirmed preference</p>
                    </div>
                    <span className="shrink-0 font-semibold text-primary">
                      {formatPreferenceValue(pref.category, pref.value)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-outline-variant pt-3 text-xs">
            <span className="text-muted">Browser local profile only</span>
            <button
              type="button"
              onClick={() => onNavigate('/memory')}
              className="font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
            >
              Manage Memory →
            </button>
          </div>
        </Card>
      </section>

      {/* Training Summary Metrics */}
      <section aria-label="Training summary metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Completed workouts"
          value={completedSessions.length}
          sublabel={
            incompleteCount > 0 || cancelledCount > 0
              ? `${incompleteCount} incomplete · ${cancelledCount} cancelled`
              : 'Eligible sessions'
          }
          accent={completedSessions.length > 0 ? 'primary' : 'default'}
          icon={<CheckCircle2 className="h-4 w-4" />}
        />
        <MetricCard
          label="Valid repetitions"
          value={totalValidReps}
          sublabel="Across completed sessions"
          icon={<Dumbbell className="h-4 w-4" />}
        />
        <MetricCard
          label="Training duration"
          value={formatTotalDuration(totalDurationSec)}
          sublabel="Measured active workout time"
          icon={<Clock className="h-4 w-4" />}
        />
        <MetricCard
          label="Personal record"
          value={
            maxRepPr?.hasRecord && maxRepPr.value !== null
              ? `${maxRepPr.value} reps`
              : 'No record yet'
          }
          sublabel={
            maxRepPr?.hasRecord
              ? 'Best single-session rep PR'
              : 'Complete a workout to set a PR'
          }
          accent={maxRepPr?.hasRecord ? 'success' : 'default'}
          icon={<Award className="h-4 w-4" />}
        />
      </section>

      {/* Recent Workout Activity + Coaching Verification Insights */}
      <section className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        <Card tone="low" padding="md" className="flex flex-col justify-between gap-4 lg:col-span-7">
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-headline text-base font-semibold text-on-surface">
                Recent workout activity
              </h2>
              <div className="flex items-center gap-3 text-xs">
                <span className="text-muted tabular-nums">
                  {sessions.length} stored session{sessions.length === 1 ? '' : 's'}
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('/history')}
                  className="font-semibold text-primary hover:underline"
                >
                  All History →
                </button>
              </div>
            </div>

            {sessions.length === 0 ? (
              <EmptyState
                title="No workout sessions recorded yet"
                description="Enable your camera and finish a tracked workout to record real repetitions, holds, and duration."
              />
            ) : (
              <ul className="flex flex-col gap-2.5">
                {sessions.slice(0, 4).map((session) => {
                  const sessionExId =
                    session.exerciseId ??
                    (session.workoutType === 'squat' ? 'bodyweight_squat' : session.workoutType);
                  const sessionExDef = tryGetExerciseDefinition(sessionExId);
                  const isHoldSession =
                    session.measurementType === 'timed_hold' ||
                    sessionExDef?.measurementType === 'timed_hold';
                  const holdSec = ((session.validHoldDurationMs ?? 0) / 1000).toFixed(1);
                  return (
                  <li
                    key={session.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-outline bg-surface px-4 py-3 text-xs"
                  >
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-on-surface">
                          {sessionExDef?.displayName ?? sessionExId}
                        </span>
                        <Badge tone={getSessionStatusTone(session.status)}>
                          {session.status}
                        </Badge>
                      </div>
                      <span className="text-[11px] text-muted">
                        {formatSessionDate(session.timestampIso)}
                      </span>
                    </div>

                    <div className="flex items-center gap-4 font-metric text-sm font-semibold text-on-surface tabular-nums">
                      <span>
                        {isHoldSession
                          ? `${holdSec}s hold`
                          : `${session.validReps}${session.targetReps ? `/${session.targetReps}` : ''} reps`}
                      </span>
                      <span className="text-on-surface-variant">{session.durationSec}s</span>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(`/report?sessionId=${encodeURIComponent(session.id)}`)
                        }
                        className="font-sans text-xs font-semibold text-primary hover:underline"
                      >
                        Report →
                      </button>
                    </div>
                  </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => onNavigate('/workouts')}
                className="font-semibold text-primary hover:underline"
              >
                Workout Planner →
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/progress')}
                className="font-semibold text-on-surface-variant hover:text-on-surface"
              >
                Progress Analytics
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/records')}
                className="font-semibold text-on-surface-variant hover:text-on-surface"
              >
                Personal Records
              </button>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/settings')}
              className="text-muted hover:text-on-surface"
            >
              Settings &amp; Privacy
            </button>
          </div>
        </Card>

        <Card tone="low" padding="md" className="flex flex-col gap-4 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 font-headline text-base font-semibold text-on-surface">
              <Activity className="h-4 w-4 text-primary" aria-hidden="true" />
              Coaching insights
            </h2>
            <div className="flex items-center gap-2">
              {verificationMeta && (
                <Badge tone={verificationMeta.tone}>{verificationMeta.label}</Badge>
              )}
              <button
                type="button"
                onClick={() => onNavigate('/coaching/verification')}
                className="text-xs font-semibold text-primary hover:underline"
              >
                Inspect →
              </button>
            </div>
          </div>

          {!latestVerification ? (
            <EmptyState
              title="No verified coaching outcomes yet"
              description="Coaching verification compares 3 valid baseline squats before an eligible tempo cue with 3 valid squats after."
            />
          ) : (
            <div className="flex flex-col gap-3 rounded-[16px] border border-outline bg-surface p-4 text-xs">
              <p className="font-semibold text-on-surface">
                Cue: &ldquo;{latestVerification.coachingInstruction}&rdquo;
              </p>
              <div className="grid grid-cols-2 gap-3 tabular-nums">
                <div>
                  <span className="block text-[11px] text-muted">Baseline SD</span>
                  <span className="font-metric text-base font-semibold text-on-surface">
                    {latestVerification.baselineStats
                      ? `${(latestVerification.baselineStats.populationStdDevMs / 1000).toFixed(2)}s`
                      : 'Unavailable'}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-muted">Post-cue SD</span>
                  <span className="font-metric text-base font-semibold text-primary">
                    {latestVerification.postCoachingStats
                      ? `${(latestVerification.postCoachingStats.populationStdDevMs / 1000).toFixed(2)}s`
                      : 'Unavailable'}
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-on-surface-variant">
                {latestVerification.explanation}
              </p>
            </div>
          )}
        </Card>
      </section>
    </div>
  );
}

/**
 * Connected Overview page selecting real state from Zustand, storage adapters,
 * backend TrainingProfile endpoint (with offline fallback), and AppRuntimeProvider.
 */
export function OverviewPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { voice, camera, workoutRuntime } = useAppRuntime();
  const workout = useAppStore((s) => s.workout);
  const trainerMemoryRecords = useAppStore((s) => s.trainerMemoryRecords);
  const memoryRevision = useAppStore((s) => s.memoryRevision);
  const lastSavedSessionId = useAppStore((s) => s.lastSavedSessionId);
  const recommendationRevision = useAppStore((s) => s.recommendationRevision);
  const verificationSnapshot = useAppStore((s) => s.verificationSnapshot);
  const applyApprovedWorkoutTarget = useAppStore((s) => s.applyApprovedWorkoutTarget);
  const bumpRecommendationRevision = useAppStore((s) => s.bumpRecommendationRevision);

  const [backendError, setBackendError] = useState<string | null>(null);
  const [backendErrorInfo, setBackendErrorInfo] = useState<ClassifiedApiError | null>(null);
  const [recommendationError, setRecommendationError] = useState<string | null>(null);
  const [analyzedCount, setAnalyzedCount] = useState(0);

  const sessions = useMemo(() => {
    void lastSavedSessionId;
    return defaultWorkoutStorage.loadSessions();
  }, [lastSavedSessionId]);

  const personalRecords = useMemo(
    () => [
      computePersonalRecord(sessions, 'max_repetitions'),
      computePersonalRecord(sessions, 'best_session'),
      computePersonalRecord(sessions, 'best_squat_depth'),
    ],
    [sessions],
  );

  const storedRecommendations = useMemo(() => {
    void recommendationRevision;
    void memoryRevision;
    return defaultRecommendationStorage.loadRecords();
  }, [recommendationRevision, memoryRevision]);

  const latestPersistedVerification = useMemo<CoachingVerificationResult | null>(() => {
    if (verificationSnapshot.latestResult) {
      return verificationSnapshot.latestResult;
    }
    for (const s of sessions) {
      if (s.coachingVerifications && s.coachingVerifications.length > 0) {
        return s.coachingVerifications[s.coachingVerifications.length - 1] ?? null;
      }
    }
    return null;
  }, [verificationSnapshot.latestResult, sessions]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function syncProfileAndRecommendation() {
      try {
        const profile = await fetchTrainingProfile({ signal: controller.signal });
        if (cancelled) return;
        setBackendError(null);
        setBackendErrorInfo(null);
        setAnalyzedCount(profile.analyzedSessionCount);
        await reconcileRecommendationWithStorage({
          profile,
          currentTargetReps: useAppStore.getState().workout.targetReps,
          signal: controller.signal,
        });
        if (!cancelled) {
          bumpRecommendationRevision();
        }
      } catch (error) {
        if (cancelled || (error instanceof Error && error.name === 'AbortError')) {
          return;
        }
        const classified = classifyTrainingProfileError(error, 'overview');
        if (classified.diagnosticDetails) {
          useAppStore.getState().addDiagnostic({
            level: 'warn',
            subsystem: 'server',
            message: `Profile API (${classified.kind}): ${classified.diagnosticDetails}`,
          });
        }
        setBackendErrorInfo(classified);
        setBackendError(classified.message);
      }
    }

    void syncProfileAndRecommendation();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [lastSavedSessionId, bumpRecommendationRevision]);

  const latestRecommendation = storedRecommendations[0] ?? null;

  const handleApproveRec = useCallback(() => {
    if (!latestRecommendation) return;
    const result = approveRecommendationInUI({
      recommendation: latestRecommendation,
      analyzedSessionCount: analyzedCount,
      workoutStatus: workout.status,
      applyApprovedWorkoutTarget,
    });
    if (!result.ok) {
      setRecommendationError(result.error);
      return;
    }
    setRecommendationError(null);
    bumpRecommendationRevision();
  }, [
    latestRecommendation,
    analyzedCount,
    workout.status,
    applyApprovedWorkoutTarget,
    bumpRecommendationRevision,
  ]);

  const handleDismissRec = useCallback(() => {
    if (!latestRecommendation) return;
    const result = dismissRecommendationInUI({
      recommendation: latestRecommendation,
      analyzedSessionCount: analyzedCount,
      bumpRecommendationRevision,
    });
    if (!result.ok) {
      setRecommendationError(result.error);
      return;
    }
    setRecommendationError(null);
  }, [latestRecommendation, analyzedCount, bumpRecommendationRevision]);

  const now = new Date();
  const dateLabel = now.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
  const greeting = getNeutralGreeting(now.getHours());
  const latestTranscript =
    voice.voiceTranscript.length > 0
      ? voice.voiceTranscript[voice.voiceTranscript.length - 1]
      : null;

  return (
    <OverviewView
      dateLabel={dateLabel}
      greeting={greeting}
      workout={workout}
      cameraStatus={camera.cameraStatus}
      voiceStatus={voice.voiceStatus}
      agentActivity={voice.agentActivity}
      latestTranscript={latestTranscript}
      sessions={sessions}
      personalRecords={personalRecords}
      latestRecommendation={latestRecommendation}
      recommendationError={recommendationError}
      trainerMemoryRecords={trainerMemoryRecords}
      latestVerification={latestPersistedVerification}
      backendError={backendError}
      backendErrorInfo={backendErrorInfo}
      onConnectVoice={() => void voice.connect()}
      onDisconnectVoice={() => void voice.disconnect()}
      onReconnectVoice={() => void voice.reconnect()}
      onStartCamera={() => void camera.startCamera()}
      onStartWorkout={() => void workoutRuntime.startWorkout()}
      onPauseWorkout={() => void workoutRuntime.pauseWorkout()}
      onResumeWorkout={() => void workoutRuntime.resumeWorkout()}
      onEndWorkout={() => void workoutRuntime.endWorkout()}
      onApproveRecommendation={handleApproveRec}
      onDismissRecommendation={handleDismissRec}
      onOpenDiagnostics={() => onNavigate('/diagnostics')}
      onNavigate={onNavigate}
    />
  );
}

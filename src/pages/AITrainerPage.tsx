import { useState } from 'react';
import {
  Activity,
  ArrowRight,
  Brain,
  Camera,
  Compass,
  Dumbbell,
  MessageSquare,
  Mic,
  PanelRightClose,
  PanelRightOpen,
  PhoneOff,
  Play,
  RefreshCw,
  Terminal,
} from 'lucide-react';
import { tryGetExerciseDefinition } from '../exercises/exerciseRegistry';
import { useAppRuntime } from '../app/AppRuntimeProvider';
import { resolveEffectiveRestSeconds } from '../engines/trainerMemoryEngine';
import { DEFAULT_REST_SECONDS } from '../engines/workoutLifecycle';
import { useAppStore, type AgentActivityState, type AgentToolLogEntry } from '../stores/appStore';
import type { WorkoutContext } from '../features/agent/workoutContext';
import type { CameraStatus } from '../features/camera/cameraLifecycle';
import type {
  VoiceConnectionState,
  VoiceErrorInfo,
  VoiceTranscriptEntry,
} from '../features/voice/voiceTypes';
import type { WorkoutState } from '../types/contracts';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
} from '../components/ui';
import { TrainerOrb, resolveTrainerOrbState } from '../components/voice/TrainerOrb';

export interface AITrainerViewProps {
  voiceStatus: VoiceConnectionState;
  voiceError: VoiceErrorInfo | null;
  agentActivity: AgentActivityState;
  voiceTranscript: VoiceTranscriptEntry[];
  toolLogs: AgentToolLogEntry[];
  workout: WorkoutState;
  cameraStatus: CameraStatus;
  effectiveRestSeconds: number;
  effectiveRestFromPreference: boolean;
  publishedContext: WorkoutContext | null;
  lastContextPublishedAtIso: string | null;
  showContextRail: boolean;
  onToggleContextRail: () => void;
  onConnectVoice: () => void;
  onDisconnectVoice: () => void;
  onReconnectVoice: () => void;
  onStartCamera: () => void;
  onStartWorkout: () => void;
  onNavigate: (path: string) => void;
}

const SUGGESTED_SPOKEN_PROMPTS = [
  '“Start a workout”',
  '“Switch exercise to push-up”',
  '“Pause the workout”',
  '“Start a 45 second rest timer”',
  '“Remember that I prefer 60 seconds of rest”',
  '“What is my latest workout recommendation?”',
  '“Did my squat consistency improve?”',
];

/**
 * Pure presentational Immersive AI Trainer screen aligned to Stitch `formos_ai_trainer`.
 * Exposes live TrainerOrb state, Gemini transcript, collapsible WorkoutContext + tool log rail,
 * and honest squat workout preparation without non-functional text boxes or multi-exercise mocks.
 */
export function AITrainerView({
  voiceStatus,
  voiceError,
  agentActivity,
  voiceTranscript,
  toolLogs,
  workout,
  cameraStatus,
  effectiveRestSeconds,
  effectiveRestFromPreference,
  publishedContext,
  lastContextPublishedAtIso,
  showContextRail,
  onToggleContextRail,
  onConnectVoice,
  onDisconnectVoice,
  onReconnectVoice,
  onStartCamera,
  onStartWorkout,
  onNavigate,
}: AITrainerViewProps) {
  const orbMeta = resolveTrainerOrbState({
    voiceStatus,
    agentActivity,
    workoutStatus: workout.status,
  });

  const isVoiceBusy =
    voiceStatus === 'requesting_permission' ||
    voiceStatus === 'connecting' ||
    voiceStatus === 'reconnecting';
  const isVoiceActive =
    voiceStatus === 'connected' || voiceStatus === 'listening' || voiceStatus === 'speaking';
  const canConnect = voiceStatus === 'disconnected' || voiceStatus === 'error';

  const activeExerciseDef = tryGetExerciseDefinition(workout.exerciseId);
  const activeExerciseName = activeExerciseDef?.displayName ?? workout.exerciseId;
  const isTimedHold = activeExerciseDef?.measurementType === 'timed_hold';

  return (
    <div className="flex flex-col gap-6 xl:flex-row xl:items-start">
      {/* Center: Immersive Voice-First Trainer Canvas */}
      <div className="flex min-w-0 flex-1 flex-col gap-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-outline pb-4">
          <div className="flex items-center gap-2.5">
            <Badge
              tone={
                orbMeta.state === 'error'
                  ? 'error'
                  : isVoiceActive
                    ? 'primary'
                    : 'neutral'
              }
              dot
              pulseDot={isVoiceActive}
            >
              {orbMeta.label}
            </Badge>
            <span className="text-xs text-muted">Agent: {agentActivity.replace(/_/g, ' ')}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canConnect && (
              <Button
                size="sm"
                variant="primary"
                loading={isVoiceBusy}
                onClick={onConnectVoice}
                icon={<Mic className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                {voiceStatus === 'error' ? 'Retry Voice' : 'Connect Gemini Live'}
              </Button>
            )}
            {(isVoiceActive || isVoiceBusy) && (
              <Button
                size="sm"
                variant="danger"
                onClick={onDisconnectVoice}
                icon={<PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Disconnect
              </Button>
            )}
            {(isVoiceActive || voiceStatus === 'error') && (
              <Button
                size="sm"
                variant="secondary"
                onClick={onReconnectVoice}
                icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Reconnect
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              onClick={onToggleContextRail}
              icon={
                showContextRail ? (
                  <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <PanelRightOpen className="h-3.5 w-3.5" aria-hidden="true" />
                )
              }
            >
              {showContextRail ? 'Hide Context' : 'Context'}
            </Button>
          </div>
        </header>

        {voiceError && (
          <ErrorState
            title="Voice connection issue"
            message={voiceError.message}
            onRetry={onReconnectVoice}
            retryLabel="Reconnect Voice"
          />
        )}

        {/* Centerpiece Animated FORMOS Orb */}
        <Card tone="low" padding="lg" className="flex flex-col items-center gap-6">
          <TrainerOrb
            voiceStatus={voiceStatus}
            agentActivity={agentActivity}
            workoutStatus={workout.status}
            size="lg"
          />

          <div className="text-center">
            <h1 className="font-display text-2xl font-medium tracking-tight text-on-surface lg:text-3xl">
              {isVoiceActive ? 'Speak naturally with FORMOS' : 'AI Voice Trainer'}
            </h1>
            <p className="mt-1.5 max-w-xl text-sm text-on-surface-variant">
              Bidirectional Gemini Live conversation with validated workout actions, live pose
              context synchronization, and persistent trainer memory.
            </p>
          </div>

          {/* Real Live Transcript */}
          <div className="w-full max-w-2xl rounded-[16px] border border-outline bg-surface p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface">
                <MessageSquare className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Live transcript
              </span>
              <span className="text-[11px] text-muted tabular-nums">
                {voiceTranscript.length} turn{voiceTranscript.length === 1 ? '' : 's'}
              </span>
            </div>

            {voiceTranscript.length === 0 ? (
              <EmptyState
                title={isVoiceActive ? 'Listening for your voice' : 'Voice session idle'}
                description={
                  isVoiceActive
                    ? 'Ask about your training profile, switch exercises, save a preference, or prepare a session.'
                    : 'Click “Connect Gemini Live” above to grant microphone permission and start talking.'
                }
              />
            ) : (
              <ul className="flex max-h-72 flex-col gap-3 overflow-y-auto pr-1">
                {voiceTranscript.map((entry) => (
                  <li
                    key={entry.id}
                    className={`rounded-[12px] border px-4 py-3 text-sm ${
                      entry.role === 'assistant'
                        ? 'border-primary/30 bg-primary-container/25 text-on-surface'
                        : 'border-outline bg-surface-container-low text-on-surface-variant'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                      <span className={entry.role === 'assistant' ? 'text-primary' : 'text-muted'}>
                        {entry.role === 'assistant' ? 'FORMOS' : 'You'}
                      </span>
                      <span className="text-muted tabular-nums">
                        {new Date(entry.timestampIso).toLocaleTimeString()}
                      </span>
                    </div>
                    <p className="mt-1 leading-relaxed">{entry.text}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Suggested Spoken Prompts (Reference chips, not fake navigation triggers) */}
          <div className="w-full max-w-2xl">
            <p className="mb-2 text-[11px] font-semibold tracking-wider text-muted uppercase">
              Suggested voice commands
            </p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTED_SPOKEN_PROMPTS.map((prompt) => (
                <span
                  key={prompt}
                  className="rounded-full border border-outline bg-surface px-3 py-1 text-xs text-on-surface-variant"
                >
                  {prompt}
                </span>
              ))}
            </div>
          </div>
        </Card>

        {/* Functional Exercise Session Preparation Card */}
        <Card tone="low" padding="md" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant pb-3">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
                <Dumbbell className="h-3.5 w-3.5" aria-hidden="true" />
                Workout preparation · Multi-exercise studio
              </span>
              <h2 className="mt-0.5 font-headline text-xl font-semibold text-on-surface">
                {activeExerciseName}
              </h2>
            </div>
            <Badge tone={workout.status === 'active' ? 'primary' : 'neutral'}>
              State: {workout.status}
            </Badge>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-[12px] border border-outline bg-surface p-3.5">
              <span className="text-[11px] text-muted">
                {isTimedHold ? 'Hold target' : 'Target repetitions'}
              </span>
              <p className="mt-0.5 font-metric text-lg font-semibold text-on-surface tabular-nums">
                {isTimedHold ? `${workout.holdTargetSeconds ?? 30}s hold` : `${workout.targetReps} reps`}
              </p>
            </div>
            <div className="rounded-[12px] border border-outline bg-surface p-3.5">
              <span className="text-[11px] text-muted">Rest preset</span>
              <p className="mt-0.5 font-metric text-lg font-semibold text-primary tabular-nums">
                {effectiveRestSeconds}s{effectiveRestFromPreference ? ' (pref)' : ''}
              </p>
            </div>
            <div className="rounded-[12px] border border-outline bg-surface p-3.5">
              <span className="text-[11px] text-muted">Vision readiness</span>
              <p className="mt-0.5 text-sm font-semibold text-on-surface">
                {cameraStatus === 'active' ? 'Camera ready' : `Camera: ${cameraStatus}`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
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
                  onClick={() => {
                    onStartWorkout();
                    onNavigate('/live');
                  }}
                  icon={<Play className="h-4 w-4" aria-hidden="true" />}
                >
                  Start {activeExerciseName}
                </Button>
              )}

            <Button
              variant="secondary"
              onClick={() => onNavigate('/live')}
              icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            >
              Open Live Workout
            </Button>

            <Button
              variant="ghost"
              onClick={() => onNavigate('/memory')}
              icon={<Brain className="h-4 w-4" aria-hidden="true" />}
            >
              Trainer Memory
            </Button>

            <Button
              variant="ghost"
              onClick={() => onNavigate('/coaching/adaptive')}
              icon={<Compass className="h-4 w-4" aria-hidden="true" />}
            >
              Adaptive Coaching
            </Button>
          </div>
        </Card>
      </div>

      {/* Collapsible Context & Tool Execution Rail */}
      {showContextRail && (
        <aside
          aria-label="Workout context and agent actions"
          className="flex w-full shrink-0 flex-col gap-4 xl:w-80"
        >
          <Card tone="low" padding="md" className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-on-surface uppercase">
                <Activity className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Live Workout Context
              </h2>
              {lastContextPublishedAtIso && (
                <span className="text-[11px] text-muted tabular-nums">
                  {new Date(lastContextPublishedAtIso).toLocaleTimeString()}
                </span>
              )}
            </div>

            {!publishedContext ? (
              <p className="text-xs text-on-surface-variant">
                Connect Gemini Live to synchronize structured workout context frames automatically.
              </p>
            ) : (
              <dl className="space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-muted">Workout</dt>
                  <dd className="font-semibold text-on-surface">
                    {publishedContext.sessionStatus}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted">Reps / Target</dt>
                  <dd className="font-semibold text-on-surface tabular-nums">
                    {publishedContext.validReps} / {publishedContext.targetReps}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted">Set</dt>
                  <dd className="font-semibold text-on-surface tabular-nums">
                    {publishedContext.currentSet}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted">Tracking</dt>
                  <dd className="font-semibold text-on-surface">
                    {publishedContext.trackingStatus}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted">Confirmed prefs</dt>
                  <dd className="font-semibold text-primary tabular-nums">
                    {publishedContext.trainerMemory?.confirmedCount ?? 0}
                  </dd>
                </div>
              </dl>
            )}
          </Card>

          <Card tone="low" padding="md" className="flex flex-col gap-3">
            <h2 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-on-surface uppercase">
              <Terminal className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Agent Tool Actions
            </h2>

            {toolLogs.length === 0 ? (
              <p className="text-xs text-on-surface-variant">
                No validated tool executions logged in this session yet.
              </p>
            ) : (
              <ul className="flex max-h-72 flex-col gap-2 overflow-y-auto">
                {toolLogs.slice(0, 8).map((entry) => (
                  <li
                    key={entry.id}
                    className="rounded-[12px] border border-outline bg-surface p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-on-surface">{entry.toolName}</span>
                      <Badge tone={entry.success ? 'success' : 'warning'}>
                        {entry.success ? 'OK' : entry.code ?? 'ERR'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[11px] text-on-surface-variant">{entry.message}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </aside>
      )}
    </div>
  );
}

/** Connected /trainer page binding shared VoiceRuntime, CameraRuntime, WorkoutRuntime & Store. */
export function AITrainerPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { voice, camera, workoutRuntime } = useAppRuntime();
  const workout = useAppStore((s) => s.workout);
  const trainerMemoryRecords = useAppStore((s) => s.trainerMemoryRecords);
  const publishedContext = useAppStore((s) => s.lastPublishedWorkoutContext);
  const lastContextPublishedAtIso = useAppStore((s) => s.lastContextPublishedAtIso);
  const [showContextRail, setShowContextRail] = useState(true);

  const effectiveRest = resolveEffectiveRestSeconds({
    records: trainerMemoryRecords,
    defaultSeconds: DEFAULT_REST_SECONDS,
  });

  return (
    <AITrainerView
      voiceStatus={voice.voiceStatus}
      voiceError={voice.voiceError}
      agentActivity={voice.agentActivity}
      voiceTranscript={voice.voiceTranscript}
      toolLogs={voice.toolLogs}
      workout={workout}
      cameraStatus={camera.cameraStatus}
      effectiveRestSeconds={effectiveRest.seconds}
      effectiveRestFromPreference={effectiveRest.source === 'confirmed_preference'}
      publishedContext={publishedContext}
      lastContextPublishedAtIso={lastContextPublishedAtIso}
      showContextRail={showContextRail}
      onToggleContextRail={() => setShowContextRail((prev) => !prev)}
      onConnectVoice={() => void voice.connect()}
      onDisconnectVoice={() => void voice.disconnect()}
      onReconnectVoice={() => void voice.reconnect()}
      onStartCamera={() => void camera.startCamera()}
      onStartWorkout={() => void workoutRuntime.startWorkout()}
      onNavigate={onNavigate}
    />
  );
}

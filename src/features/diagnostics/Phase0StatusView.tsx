import { Suspense, lazy, useMemo, useState, type ReactNode } from 'react';
import {
  Activity,
  Box,
  Brain,
  Camera,
  ChevronDown,
  ChevronRight,
  Cpu,
  Database,
  Dumbbell,
  HardDrive,
  Mic,
  Power,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
  Volume2,
} from 'lucide-react';
import { useAppRuntime } from '../../app/AppRuntimeProvider';
import { Badge, Button, Card, SkeletonLoader, type BadgeTone } from '../../components/ui';
import { defaultExerciseEngineRegistry } from '../../engines/exerciseEngineRegistry';
import { TRAINER_MEMORY_CATEGORIES } from '../../engines/trainerMemoryTypes';
import { LocalStorageDatasetAdapter } from '../../ml/datasetStorage';
import type { RawRecordedClip } from '../../ml/datasetTypes';
import { isSupportedExerciseId, tryGetExerciseDefinition } from '../../exercises/exerciseRegistry';
import { SUPPORTED_EXERCISE_IDS } from '../../exercises/exerciseTypes';
import { REGISTERED_TOOL_NAMES } from '../agent/toolSchemas';
import { RECOGNITION_CLASS_LABELS } from '../../ml/exerciseRecognitionTypes';
import { RECOMMENDATION_STORAGE_KEY } from '../../services/recommendationStorage';
import { TRAINER_MEMORY_STORAGE_KEY } from '../../services/trainerMemoryStorage';
import { defaultWorkoutStorage, WORKOUT_STORAGE_KEY } from '../../services/workoutStorage';
import {
  useAppStore,
  type AgentToolLogEntry,
  type PoseEngineState,
  type ServerHealthStatus,
} from '../../stores/appStore';
import type { CoachingDecisionEvent } from '../../engines/coachingTypes';
import type { CoachingDeliveryRecord } from '../../engines/coachingVerificationTypes';
import type { ExerciseEngineSnapshot } from '../../engines/exerciseEngineTypes';
import type { SquatLiveSnapshot } from '../../engines/squatTypes';
import type { TrainerMemoryRecord } from '../../engines/trainerMemoryTypes';
import type { CameraStatus } from '../camera/cameraLifecycle';
import type { PoseTelemetrySnapshot } from '../pose/poseMetrics';
import type { AutoRecognitionSnapshot } from '../../ml/autoExerciseRecognizer';
import type { VoiceConnectionState } from '../voice/voiceTypes';
import type { DiagnosticEvent, WorkoutState } from '../../types/contracts';

const LazyCameraPosePanel = lazy(() =>
  import('../camera/CameraPosePanel').then((m) => ({ default: m.CameraPosePanel })),
);
const LazySquatLabPanel = lazy(() =>
  import('../workout/SquatLabPanel').then((m) => ({ default: m.SquatLabPanel })),
);
const LazyCoachingPanel = lazy(() =>
  import('../workout/CoachingPanel').then((m) => ({ default: m.CoachingPanel })),
);
const LazyCoachingVerificationPanel = lazy(() =>
  import('../coaching/CoachingVerificationPanel').then((m) => ({
    default: m.CoachingVerificationPanel,
  })),
);
const LazyVoiceAssistantPanel = lazy(() =>
  import('../voice/VoiceAssistantPanel').then((m) => ({ default: m.VoiceAssistantPanel })),
);
const LazyWorkoutContextDebugPanel = lazy(() =>
  import('../agent/WorkoutContextDebugPanel').then((m) => ({
    default: m.WorkoutContextDebugPanel,
  })),
);
const LazyTrainingProfilePanel = lazy(() =>
  import('../profile/TrainingProfilePanel').then((m) => ({
    default: m.TrainingProfilePanel,
  })),
);
const LazyTrainerMemoryPanel = lazy(() =>
  import('../memory/TrainerMemoryPanel').then((m) => ({ default: m.TrainerMemoryPanel })),
);

type AdvancedSectionId = 'hardware' | 'engines' | 'voice' | 'storage';

function isLocalStorageAvailable(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

function StatusRow({
  label,
  value,
  tone = 'neutral',
  icon,
}: {
  label: string;
  value: string;
  tone?: BadgeTone;
  icon: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-[14px] border border-outline bg-surface px-3.5 py-2.5 text-xs">
      <span className="flex items-center gap-2 font-medium text-on-surface-variant">
        <span className="text-primary">{icon}</span>
        {label}
      </span>
      <Badge tone={tone}>{value}</Badge>
    </div>
  );
}

function AdvancedAccordion({
  id,
  title,
  subtitle,
  open,
  onToggle,
  children,
}: {
  id: AdvancedSectionId;
  title: string;
  subtitle: string;
  open: boolean;
  onToggle: (id: AdvancedSectionId) => void;
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-[16px] border border-outline bg-surface-container-low">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`advanced-panel-${id}`}
        onClick={() => onToggle(id)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-primary"
      >
        <div className="min-w-0">
          <p className="font-headline text-sm font-semibold text-on-surface">{title}</p>
          <p className="text-xs text-muted">{subtitle}</p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-primary">
          {open ? 'Collapse' : 'Inspect'}
          {open ? (
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          )}
        </span>
      </button>
      {open && (
        <div id={`advanced-panel-${id}`} className="border-t border-outline-variant p-4">
          <Suspense fallback={<SkeletonLoader lines={4} />}>{children}</Suspense>
        </div>
      )}
    </div>
  );
}

export interface Phase0DiagnosticsViewProps {
  serverHealth: ServerHealthStatus;
  checkingServerHealth: boolean;
  onRefreshServerHealth: () => void;
  phase: string;
  workout: WorkoutState;
  cameraStatus: CameraStatus;
  poseEngine: PoseEngineState;
  poseTelemetry: PoseTelemetrySnapshot;
  trackingConfidence: number | null;
  squatSnapshot: SquatLiveSnapshot;
  engineSnapshot: ExerciseEngineSnapshot | null;
  autoRecognition: AutoRecognitionSnapshot;
  voiceStatus: VoiceConnectionState;
  toolLogs: AgentToolLogEntry[];
  coachingLatestEvent: CoachingDecisionEvent | null;
  lastSpokenCoachingEvent: CoachingDecisionEvent | null;
  coachingDeliveries: CoachingDeliveryRecord[];
  spokenCoachingEnabled: boolean;
  trainerMemoryRecords: TrainerMemoryRecord[];
  memoryRevision: number;
  recommendationRevision: number;
  diagnostics: DiagnosticEvent[];
}

export function Phase0DiagnosticsView({
  serverHealth,
  checkingServerHealth: checking,
  onRefreshServerHealth,
  phase,
  workout,
  cameraStatus,
  poseEngine,
  poseTelemetry,
  trackingConfidence,
  squatSnapshot,
  engineSnapshot,
  autoRecognition,
  voiceStatus,
  toolLogs,
  coachingLatestEvent,
  lastSpokenCoachingEvent,
  coachingDeliveries,
  spokenCoachingEnabled,
  trainerMemoryRecords,
  memoryRevision,
  recommendationRevision,
  diagnostics,
}: Phase0DiagnosticsViewProps) {

  const [cameraPanelMounted, setCameraPanelMounted] = useState(true);
  const [openAdvanced, setOpenAdvanced] = useState<Record<AdvancedSectionId, boolean>>({
    hardware: false,
    engines: false,
    voice: false,
    storage: false,
  });

  function navigateTo(path: string) {
    if (typeof window !== 'undefined' && window.history) {
      window.history.pushState(null, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  }

  function toggleAdvanced(id: AdvancedSectionId) {
    setOpenAdvanced((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  const datasetSummary = useMemo(() => {
    try {
      const clips = new LocalStorageDatasetAdapter().loadClips();
      const participants = new Set(clips.map((c: RawRecordedClip) => c.participantId));
      return { clipCount: clips.length, participantCount: participants.size };
    } catch {
      return { clipCount: 0, participantCount: 0 };
    }
  }, []);

  const storedWorkoutCount = useMemo(() => {
    try {
      return defaultWorkoutStorage.loadSessions().length;
    } catch {
      return 0;
    }
  }, []);

  const exerciseDef = tryGetExerciseDefinition(workout.exerciseId);
  const exerciseDisplayName = exerciseDef?.displayName ?? workout.exerciseId;
  const isSquat = workout.exerciseId === 'bodyweight_squat';
  const isTimedHold = exerciseDef?.measurementType === 'timed_hold';

  const registeredEnginesCount = defaultExerciseEngineRegistry.getRegisteredExerciseIds().length;
  const activeEngineReady =
    isSupportedExerciseId(workout.exerciseId) &&
    defaultExerciseEngineRegistry.hasEngine(workout.exerciseId);
  const storageAvailable = isLocalStorageAvailable();

  const liveConfidencePct =
    trackingConfidence !== null ? `${Math.round(trackingConfidence * 100)}%` : 'Unavailable';
  const landmarkVisibilityPct =
    poseTelemetry.averageVisibility !== null
      ? `${Math.round(poseTelemetry.averageVisibility * 100)}%`
      : 'Unavailable';
  const liveMovementState = isSquat
    ? squatSnapshot.state
    : (engineSnapshot?.movementState ?? 'idle');
  const liveValidReps = isSquat
    ? squatSnapshot.validReps
    : (engineSnapshot?.validReps ?? workout.completedReps);
  const liveHoldSeconds = ((engineSnapshot?.holdDurationMs ?? 0) / 1000).toFixed(1);

  const latestDelivery = coachingDeliveries[0] ?? null;
  const spokenStatusLabel = !spokenCoachingEnabled
    ? 'Disabled'
    : latestDelivery
      ? `${latestDelivery.stage} (${latestDelivery.channel})`
      : lastSpokenCoachingEvent
        ? 'Dispatched'
        : 'Standby';

  const mlTrained = autoRecognition.modelStatus === 'ready';

  return (
    <div className="flex flex-col gap-6">
      {/* Page Header */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-outline pb-5">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            FORMOS Feasibility Laboratory
          </p>
          <h1 className="mt-1 font-display text-3xl font-medium tracking-tight text-on-surface">
            System Diagnostics
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            {phase} · Runtime health, live tracking telemetry, ML classifier readiness, and
            collapsible developer tools.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            loading={checking}
            onClick={onRefreshServerHealth}
            icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Check /api/health
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => navigateTo('/diagnostics/dataset')}
            icon={<Database className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Open Dataset Collector
          </Button>
        </div>
      </header>

      {/* Section A + Section B Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Section A — System Health */}
        <Card tone="low" padding="md" aria-label="System health" className="flex flex-col gap-4 lg:col-span-6">
          <div className="flex items-center justify-between gap-2 border-b border-outline-variant pb-3">
            <h2 className="flex items-center gap-2 font-headline text-base font-semibold text-on-surface">
              <Server className="h-4 w-4 text-primary" aria-hidden="true" />
              A. System Health
            </h2>
            <Badge tone={serverHealth.status === 'ok' ? 'success' : 'warning'}>
              {serverHealth.status === 'ok' ? 'Core online' : `Backend: ${serverHealth.status}`}
            </Badge>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <StatusRow
              label="Backend API"
              value={serverHealth.status}
              tone={serverHealth.status === 'ok' ? 'success' : serverHealth.status === 'unreachable' ? 'error' : 'neutral'}
              icon={<Server className="h-3.5 w-3.5" />}
            />
            <StatusRow
              label="Camera"
              value={cameraStatus}
              tone={cameraStatus === 'active' ? 'success' : cameraStatus === 'error' ? 'error' : 'neutral'}
              icon={<Camera className="h-3.5 w-3.5" />}
            />
            <StatusRow
              label="MediaPipe Model"
              value={
                poseEngine.modelStatus === 'ready'
                  ? `ready (${poseEngine.delegate ?? 'CPU'})`
                  : poseEngine.modelStatus
              }
              tone={poseEngine.modelStatus === 'ready' ? 'success' : poseEngine.modelStatus === 'error' ? 'error' : 'neutral'}
              icon={<Cpu className="h-3.5 w-3.5" />}
            />
            <StatusRow
              label="Gemini Live"
              value={
                voiceStatus === 'connected' || voiceStatus === 'listening' || voiceStatus === 'speaking'
                  ? voiceStatus
                  : serverHealth.geminiConfigured
                    ? `${voiceStatus} (key ok)`
                    : `${voiceStatus} (no key)`
              }
              tone={
                voiceStatus === 'connected' || voiceStatus === 'listening' || voiceStatus === 'speaking'
                  ? 'success'
                  : voiceStatus === 'error'
                    ? 'error'
                    : 'neutral'
              }
              icon={<Mic className="h-3.5 w-3.5" />}
            />
            <StatusRow
              label="Tracking Engine"
              value={activeEngineReady ? `${workout.exerciseId}` : 'unavailable'}
              tone={activeEngineReady ? 'primary' : 'warning'}
              icon={<Dumbbell className="h-3.5 w-3.5" />}
            />
            <StatusRow
              label="ExerciseDB"
              value="Cached / offline fallback"
              tone="neutral"
              icon={<Activity className="h-3.5 w-3.5" />}
            />
            <StatusRow
              label="3D Renderer"
              value="Three.js lazy chunk"
              tone="success"
              icon={<Box className="h-3.5 w-3.5" />}
            />
            <StatusRow
              label="Local Storage"
              value={storageAvailable ? `Ready (${storedWorkoutCount} sessions)` : 'Unavailable'}
              tone={storageAvailable ? 'success' : 'warning'}
              icon={<HardDrive className="h-3.5 w-3.5" />}
            />
          </div>

          {serverHealth.error && (
            <p className="rounded-[12px] border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
              Backend health note: {serverHealth.error}
            </p>
          )}
        </Card>

        {/* Section B — Live Workout Diagnostics */}
        <Card tone="low" padding="md" aria-label="Live workout diagnostics" className="flex flex-col gap-4 lg:col-span-6">
          <div className="flex items-center justify-between gap-2 border-b border-outline-variant pb-3">
            <h2 className="flex items-center gap-2 font-headline text-base font-semibold text-on-surface">
              <Activity className="h-4 w-4 text-primary" aria-hidden="true" />
              B. Live Workout Diagnostics
            </h2>
            <Badge tone={workout.status === 'active' ? 'primary' : 'neutral'}>
              {workout.status}
            </Badge>
          </div>

          <dl className="grid grid-cols-2 gap-3 text-xs tabular-nums sm:grid-cols-3">
            <div className="rounded-[12px] border border-outline bg-surface p-3">
              <dt className="text-[11px] text-muted">Selected exercise</dt>
              <dd className="mt-0.5 truncate font-semibold text-on-surface">
                {exerciseDisplayName}
              </dd>
            </div>
            <div className="rounded-[12px] border border-outline bg-surface p-3">
              <dt className="text-[11px] text-muted">Tracking confidence</dt>
              <dd className="mt-0.5 font-metric text-sm font-semibold text-on-surface">
                {liveConfidencePct}
              </dd>
            </div>
            <div className="rounded-[12px] border border-outline bg-surface p-3">
              <dt className="text-[11px] text-muted">Landmark visibility</dt>
              <dd className="mt-0.5 font-metric text-sm font-semibold text-on-surface">
                {landmarkVisibilityPct}
              </dd>
            </div>
            <div className="rounded-[12px] border border-outline bg-surface p-3">
              <dt className="text-[11px] text-muted">Pose inference FPS</dt>
              <dd className="mt-0.5 font-metric text-sm font-semibold text-on-surface">
                {poseTelemetry.fps > 0 ? `${poseTelemetry.fps} FPS` : '—'}
              </dd>
            </div>
            <div className="rounded-[12px] border border-outline bg-surface p-3">
              <dt className="text-[11px] text-muted">Movement state</dt>
              <dd className="mt-0.5 font-semibold text-primary">{liveMovementState}</dd>
            </div>
            {isTimedHold ? (
              <div className="rounded-[12px] border border-outline bg-surface p-3">
                <dt className="text-[11px] text-muted">Valid hold duration</dt>
                <dd className="mt-0.5 font-metric text-sm font-semibold text-on-surface">
                  {liveHoldSeconds}s / {workout.holdTargetSeconds ?? 30}s
                </dd>
              </div>
            ) : (
              <div className="rounded-[12px] border border-outline bg-surface p-3">
                <dt className="text-[11px] text-muted">Valid repetitions</dt>
                <dd className="mt-0.5 font-metric text-sm font-semibold text-on-surface">
                  {liveValidReps} / {workout.targetReps}
                </dd>
              </div>
            )}
          </dl>

          <div className="flex flex-col gap-2 rounded-[12px] border border-outline bg-surface p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-on-surface">Latest coaching feedback</span>
              <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                <Volume2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Voice delivery: {spokenStatusLabel}
              </span>
            </div>
            <p className="text-on-surface-variant">
              {coachingLatestEvent
                ? coachingLatestEvent.message
                : 'No coaching cues fired yet in this session.'}
            </p>
          </div>
        </Card>
      </div>

      {/* Section C + Section D Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Section C — Machine Learning Status */}
        <Card tone="low" padding="md" aria-label="Machine learning status" className="flex flex-col justify-between gap-4 lg:col-span-6">
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2 border-b border-outline-variant pb-3">
              <h2 className="flex items-center gap-2 font-headline text-base font-semibold text-on-surface">
                <Brain className="h-4 w-4 text-primary" aria-hidden="true" />
                C. Machine Learning Status
              </h2>
              <Badge tone={mlTrained ? 'success' : 'warning'}>
                {mlTrained ? 'Model ready' : 'Awaiting training data'}
              </Badge>
            </div>

            {!mlTrained && (
              <div className="rounded-[12px] border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-xs text-warning">
                Custom classifier awaiting training data. Manual exercise tracking is available.
              </div>
            )}

            <dl className="grid grid-cols-2 gap-3 text-xs tabular-nums">
              <div className="rounded-[12px] border border-outline bg-surface p-3">
                <dt className="text-[11px] text-muted">Classifier availability</dt>
                <dd className="mt-0.5 font-semibold text-on-surface">
                  {mlTrained ? 'Active' : `Unavailable (${autoRecognition.modelStatus})`}
                </dd>
              </div>
              <div className="rounded-[12px] border border-outline bg-surface p-3">
                <dt className="text-[11px] text-muted">Model version</dt>
                <dd className="mt-0.5 font-semibold text-on-surface">
                  {autoRecognition.modelVersion ?? 'None (untrained)'}
                </dd>
              </div>
              <div className="rounded-[12px] border border-outline bg-surface p-3">
                <dt className="text-[11px] text-muted">Supported classes</dt>
                <dd className="mt-0.5 font-metric text-sm font-semibold text-on-surface">
                  {RECOGNITION_CLASS_LABELS.length} (10 + idle + unknown)
                </dd>
              </div>
              <div className="rounded-[12px] border border-outline bg-surface p-3">
                <dt className="text-[11px] text-muted">Recorded dataset clips</dt>
                <dd className="mt-0.5 font-metric text-sm font-semibold text-on-surface">
                  {datasetSummary.clipCount} clips · {datasetSummary.participantCount} participant(s)
                </dd>
              </div>
            </dl>

            <p className="text-xs text-on-surface-variant">
              Evaluation metrics:{' '}
              {mlTrained
                ? `Latest prediction: ${autoRecognition.detectedLabel ?? 'none'}`
                : 'Unavailable until genuine consented recordings are collected and trained.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant pt-3">
            <span className="text-[11px] text-muted">
              Privacy: Pose landmarks only (no raw video saved).
            </span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => navigateTo('/diagnostics/dataset')}
              icon={<Database className="h-3.5 w-3.5 text-primary" aria-hidden="true" />}
            >
              Open Dataset Collector
            </Button>
          </div>
        </Card>

        {/* Section D — System Capabilities */}
        <Card tone="low" padding="md" aria-label="System capabilities" className="flex flex-col justify-between gap-4 lg:col-span-6">
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2 border-b border-outline-variant pb-3">
              <h2 className="flex items-center gap-2 font-headline text-base font-semibold text-on-surface">
                <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                D. System Capabilities
              </h2>
              <Badge tone="neutral">Deterministic + Local-First</Badge>
            </div>

            <dl className="grid grid-cols-2 gap-3 text-xs tabular-nums sm:grid-cols-3">
              <div className="rounded-[12px] border border-outline bg-surface p-3">
                <dt className="text-[11px] text-muted">Catalogue exercises</dt>
                <dd className="mt-0.5 font-metric text-lg font-semibold text-primary">
                  {SUPPORTED_EXERCISE_IDS.length}
                </dd>
              </div>
              <div className="rounded-[12px] border border-outline bg-surface p-3">
                <dt className="text-[11px] text-muted">Tracking engines</dt>
                <dd className="mt-0.5 font-metric text-lg font-semibold text-on-surface">
                  {registeredEnginesCount}
                </dd>
              </div>
              <div className="rounded-[12px] border border-outline bg-surface p-3">
                <dt className="text-[11px] text-muted">3D demo animations</dt>
                <dd className="mt-0.5 font-metric text-lg font-semibold text-on-surface">
                  {SUPPORTED_EXERCISE_IDS.length}
                </dd>
              </div>
              <div className="rounded-[12px] border border-outline bg-surface p-3">
                <dt className="text-[11px] text-muted">Validated agent tools</dt>
                <dd className="mt-0.5 font-metric text-lg font-semibold text-on-surface">
                  {REGISTERED_TOOL_NAMES.length}
                </dd>
              </div>
              <div className="rounded-[12px] border border-outline bg-surface p-3">
                <dt className="text-[11px] text-muted">Memory categories</dt>
                <dd className="mt-0.5 font-metric text-lg font-semibold text-on-surface">
                  {TRAINER_MEMORY_CATEGORIES.length}
                </dd>
              </div>
              <div className="rounded-[12px] border border-outline bg-surface p-3">
                <dt className="text-[11px] text-muted">Validation status</dt>
                <dd className="mt-0.5 font-semibold text-warning">Hardware pending</dd>
              </div>
            </dl>
          </div>

          <p className="border-t border-outline-variant pt-3 text-xs text-on-surface-variant">
            Automated unit, API schema, and ML preprocessing checks run via Vitest &amp; Python.
            Physical webcam, microphone, speaker, and 10-exercise live checks remain subject to real
            device verification.
          </p>
        </Card>
      </div>

      {/* Collapsed Advanced Developer Diagnostics */}
      <section aria-label="Advanced developer diagnostics" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 pt-2">
          <h2 className="flex items-center gap-2 font-headline text-sm font-semibold tracking-wider text-on-surface-variant uppercase">
            <Terminal className="h-4 w-4 text-primary" aria-hidden="true" />
            Advanced Developer Diagnostics
          </h2>
          <span className="text-xs text-muted">Collapsed &amp; lazy-loaded on demand</span>
        </div>

        <AdvancedAccordion
          id="hardware"
          title="Camera Hardware, Pose Landmarks & Raw Telemetry"
          subtitle="Mount/unmount low-level MediaPipe camera stream lab and inspect raw pose telemetry."
          open={openAdvanced.hardware}
          onToggle={toggleAdvanced}
        >
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted">Low-level camera panel mount toggle</span>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setCameraPanelMounted((prev) => !prev)}
                icon={<Power className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                {cameraPanelMounted ? 'Unmount Camera Panel' : 'Mount Camera Panel'}
              </Button>
            </div>
            {cameraPanelMounted && <LazyCameraPosePanel />}
            <pre className="max-h-52 overflow-auto rounded-[12px] border border-outline bg-surface p-3 font-mono text-[11px] text-on-surface-variant">
              {JSON.stringify({ cameraStatus, poseEngine, poseTelemetry }, null, 2)}
            </pre>
          </div>
        </AdvancedAccordion>

        <AdvancedAccordion
          id="engines"
          title="Exercise Engine Lab, Coaching Decisions & Synthetic Verification"
          subtitle="Squat mechanics inspector, CoachingDecisionEngine trace, and isolated verification fixture."
          open={openAdvanced.engines}
          onToggle={toggleAdvanced}
        >
          <div className="flex flex-col gap-4">
            <LazySquatLabPanel />
            <LazyCoachingPanel />
            <LazyCoachingVerificationPanel />
          </div>
        </AdvancedAccordion>

        <AdvancedAccordion
          id="voice"
          title="Voice Proxy, Context Bridge, Tool Logs & Event Stream"
          subtitle="Gemini Live WebSocket tester, WorkoutContext snapshot, executed tool calls, and diagnostic log."
          open={openAdvanced.voice}
          onToggle={toggleAdvanced}
        >
          <div className="flex flex-col gap-4">
            <LazyVoiceAssistantPanel />
            <LazyWorkoutContextDebugPanel />
            <div className="rounded-[12px] border border-outline bg-surface p-3">
              <p className="mb-2 text-xs font-semibold text-on-surface">
                Executed tool logs ({toolLogs.length}) &amp; Diagnostics ({diagnostics.length})
              </p>
              <ul className="max-h-56 space-y-1.5 overflow-auto font-mono text-[11px] text-on-surface-variant">
                {diagnostics.slice(0, 20).map((item) => (
                  <li key={item.id} className="rounded border border-outline/60 px-2.5 py-1.5">
                    [{item.level.toUpperCase()}] [{item.subsystem}] {item.message} ·{' '}
                    {item.timestampIso}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </AdvancedAccordion>

        <AdvancedAccordion
          id="storage"
          title="Training Profile Internals, Recommendation Lifecycle & Trainer Memory"
          subtitle="Raw backend profile tester, memory revision counters, and localStorage namespace diagnostics."
          open={openAdvanced.storage}
          onToggle={toggleAdvanced}
        >
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-2 rounded-[12px] border border-outline bg-surface p-3 text-xs sm:grid-cols-3">
              <div>
                <span className="text-muted">Sessions key:</span>{' '}
                <code className="text-primary">{WORKOUT_STORAGE_KEY}</code>
              </div>
              <div>
                <span className="text-muted">Recommendations rev:</span>{' '}
                <code className="text-primary">
                  {RECOMMENDATION_STORAGE_KEY} (#{recommendationRevision})
                </code>
              </div>
              <div>
                <span className="text-muted">Memory records / rev:</span>{' '}
                <code className="text-primary">
                  {TRAINER_MEMORY_STORAGE_KEY} ({trainerMemoryRecords.length} / #{memoryRevision})
                </code>
              </div>
            </div>
            <LazyTrainingProfilePanel />
            <LazyTrainerMemoryPanel />
            <pre className="max-h-52 overflow-auto rounded-[12px] border border-outline bg-surface p-3 font-mono text-[11px] text-on-surface-variant">
              {JSON.stringify({ workout, autoRecognition }, null, 2)}
            </pre>
          </div>
        </AdvancedAccordion>
      </section>
    </div>
  );
}

export function Phase0StatusView() {
  const { serverHealth, checkingServerHealth, refreshServerHealth } = useAppRuntime();
  const phase = useAppStore((s) => s.phase);
  const workout = useAppStore((s) => s.workout);
  const cameraStatus = useAppStore((s) => s.cameraStatus);
  const poseEngine = useAppStore((s) => s.poseEngine);
  const poseTelemetry = useAppStore((s) => s.poseTelemetry);
  const trackingConfidence = useAppStore((s) => s.trackingConfidence);
  const squatSnapshot = useAppStore((s) => s.squatSnapshot);
  const engineSnapshot = useAppStore((s) => s.engineSnapshot);
  const autoRecognition = useAppStore((s) => s.autoRecognition);
  const voiceStatus = useAppStore((s) => s.voiceStatus);
  const toolLogs = useAppStore((s) => s.toolLogs);
  const coachingLatestEvent = useAppStore((s) => s.coachingLatestEvent);
  const lastSpokenCoachingEvent = useAppStore((s) => s.lastSpokenCoachingEvent);
  const coachingDeliveries = useAppStore((s) => s.coachingDeliveries);
  const spokenCoachingEnabled = useAppStore((s) => s.spokenCoachingEnabled);
  const trainerMemoryRecords = useAppStore((s) => s.trainerMemoryRecords);
  const memoryRevision = useAppStore((s) => s.memoryRevision);
  const recommendationRevision = useAppStore((s) => s.recommendationRevision);
  const diagnostics = useAppStore((s) => s.diagnostics);

  return (
    <Phase0DiagnosticsView
      serverHealth={serverHealth}
      checkingServerHealth={checkingServerHealth}
      onRefreshServerHealth={() => void refreshServerHealth()}
      phase={phase}
      workout={workout}
      cameraStatus={cameraStatus}
      poseEngine={poseEngine}
      poseTelemetry={poseTelemetry}
      trackingConfidence={trackingConfidence}
      squatSnapshot={squatSnapshot}
      engineSnapshot={engineSnapshot}
      autoRecognition={autoRecognition}
      voiceStatus={voiceStatus}
      toolLogs={toolLogs}
      coachingLatestEvent={coachingLatestEvent}
      lastSpokenCoachingEvent={lastSpokenCoachingEvent}
      coachingDeliveries={coachingDeliveries}
      spokenCoachingEnabled={spokenCoachingEnabled}
      trainerMemoryRecords={trainerMemoryRecords}
      memoryRevision={memoryRevision}
      recommendationRevision={recommendationRevision}
      diagnostics={diagnostics}
    />
  );
}

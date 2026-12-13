import type {
  CoachingVerificationLifecycleState,
  CoachingVerificationOutcome,
  CoachingVerificationSnapshot,
} from '../../engines/coachingVerificationTypes';
import { retrieveRelevantTrainerContext } from '../../engines/trainerMemoryEngine';
import type {
  MemoryRetrievalIntent,
  RelevantTrainerMemoryContext,
  TrainerMemoryRecord,
} from '../../engines/trainerMemoryTypes';
import { computeSquatSessionSummary } from '../../engines/squatAnalysis';
import type {
  FormIssueCode,
  SquatDepthClass,
  SquatEngineState,
  SquatLiveSnapshot,
} from '../../engines/squatTypes';
import type { CoachingDecisionEvent } from '../../engines/coachingTypes';
import type { ExerciseEngineSnapshot } from '../../engines/exerciseEngineTypes';
import type { AutoRecognitionSnapshot } from '../../ml/autoExerciseRecognizer';
import { tryGetExerciseDefinition } from '../../exercises/exerciseRegistry';
import type { ExerciseMeasurementType, SupportedExerciseId } from '../../exercises/exerciseTypes';
import type { WorkoutState } from '../../types/contracts';
import type { CameraStatus } from '../camera/cameraLifecycle';
import type { PoseTelemetrySnapshot, TrackingStatus } from '../pose/poseMetrics';

export type WorkoutSessionStatus =
  | 'idle'
  | 'ready'
  | 'active'
  | 'paused'
  | 'resting'
  | 'completed'
  | 'cancelled';

export interface WorkoutContextFormFeedback {
  readonly code: FormIssueCode;
  readonly issue: string;
  readonly measurement: string;
  readonly severity: 'info' | 'warning' | 'error';
  readonly correction: string;
}

export interface WorkoutContextSummary {
  readonly totalRepetitions: number;
  readonly validRepetitions: number;
  readonly incompleteRepetitions: number;
  readonly averageTempoNotation: string | null;
  readonly averageRepDurationSec: number | null;
  readonly averageDepth: SquatDepthClass | null;
  readonly sessionDurationSec: number;
  readonly feedbackFrequency: Readonly<Record<FormIssueCode, number>>;
}

export interface WorkoutContextVerificationSummary {
  readonly state: CoachingVerificationLifecycleState;
  readonly coachingInstruction: string | null;
  readonly metric: 'tempo_consistency';
  readonly dataSufficiency: 'sufficient' | 'insufficient' | 'interrupted' | 'pending';
  readonly baselineCount: number;
  readonly postCount: number;
  readonly baselineMeanSec: number | null;
  readonly postMeanSec: number | null;
  readonly baselineStdDevSec: number | null;
  readonly postStdDevSec: number | null;
  readonly absoluteChangeMs: number | null;
  readonly percentageReduction: number | null;
  readonly outcome: CoachingVerificationOutcome | 'pending';
  readonly explanation: string;
  readonly limitations: string[];
}

export interface WorkoutContext {
  readonly sessionId: string | null;
  readonly sessionStatus: WorkoutSessionStatus;
  readonly exerciseId?: SupportedExerciseId;
  readonly exerciseName: string;
  readonly measurementType?: ExerciseMeasurementType;
  readonly trackingEngineAvailable?: boolean;
  readonly referenceAnimationAvailable?: boolean;
  readonly targetReps: number;
  readonly holdTargetSeconds?: number;
  readonly currentSet: number;
  readonly restRemainingSeconds: number;
  readonly validReps: number;
  readonly incompleteReps: number;
  readonly holdDurationMs?: number;
  readonly exerciseMeasurements?: Record<string, number | string | null>;
  readonly detectedExercise?: string | null;
  readonly classifierConfidence?: number | null;
  readonly latestCoachingFeedback?: string | null;
  readonly squatState: SquatEngineState;
  readonly currentDepth: SquatDepthClass | null;
  readonly averageDepth: SquatDepthClass | null;
  readonly latestTempo: string | null;
  readonly averageTempo: string | null;
  readonly latestFormFeedback: WorkoutContextFormFeedback | null;
  readonly trackingStatus: TrackingStatus | 'camera_disconnected';
  readonly trackingConfidence: number | null;
  readonly cameraStatus: CameraStatus;
  readonly trackingPaused: boolean;
  readonly sessionDurationSec: number | null;
  readonly sessionSummary: WorkoutContextSummary | null;
  readonly latestVerification: WorkoutContextVerificationSummary | null;
  readonly trainerMemory: RelevantTrainerMemoryContext | null;
  readonly updatedAtIso: string;
}

export interface WorkoutStoreSource {
  workout: Pick<WorkoutState, 'exerciseId'> &
    Partial<
      Pick<
        WorkoutState,
        | 'status'
        | 'measurementType'
        | 'targetReps'
        | 'holdTargetSeconds'
        | 'holdDurationMs'
        | 'currentSet'
        | 'restRemainingSeconds'
      >
    >;
  cameraStatus: CameraStatus;
  poseTelemetry: Pick<PoseTelemetrySnapshot, 'trackingStatus'> &
    Partial<Pick<PoseTelemetrySnapshot, 'averageVisibility'>>;
  trackingConfidence?: number | null;
  squatSnapshot: SquatLiveSnapshot;
  engineSnapshot?: ExerciseEngineSnapshot | null;
  autoRecognition?: AutoRecognitionSnapshot | null;
  coachingLatestEvent?: CoachingDecisionEvent | null;
  verificationSnapshot?: CoachingVerificationSnapshot | null;
  trainerMemoryRecords?: readonly TrainerMemoryRecord[];
  workoutSessionId?: string | null;
  squatSessionStartedAtMs: number | null;
  squatSessionEndedAtMs: number | null;
  squatSessionEpoch: number;
  pausedAtMs?: number | null;
  pausedAccumulatedMs?: number;
}

const EXERCISE_DISPLAY_NAMES: Record<string, string> = {
  bodyweight_squat: 'Bodyweight Squat',
};

export function formatExerciseName(exerciseId: string): string {
  return EXERCISE_DISPLAY_NAMES[exerciseId] ?? exerciseId;
}

/**
 * Computes active workout duration excluding paused intervals.
 */
export function computeActiveSessionDurationMs(
  source: Pick<
    WorkoutStoreSource,
    'squatSessionStartedAtMs' | 'squatSessionEndedAtMs' | 'pausedAtMs' | 'pausedAccumulatedMs'
  >,
  nowMs = Date.now(),
): number | null {
  const { squatSessionStartedAtMs, squatSessionEndedAtMs, pausedAtMs, pausedAccumulatedMs = 0 } =
    source;
  if (squatSessionStartedAtMs === null) {
    return null;
  }
  const endRef = squatSessionEndedAtMs ?? pausedAtMs ?? nowMs;
  return Math.max(0, endRef - squatSessionStartedAtMs - pausedAccumulatedMs);
}

/**
 * Extracts a read-only, strongly typed WorkoutContext from authoritative store state.
 * Never fabricates missing metrics; uses explicit null or disconnected states instead.
 */
export function extractWorkoutContext(
  source: WorkoutStoreSource,
  nowMs = Date.now(),
): WorkoutContext {
  const {
    workout,
    cameraStatus,
    poseTelemetry,
    squatSnapshot,
    workoutSessionId,
    squatSessionStartedAtMs,
    squatSessionEndedAtMs,
    squatSessionEpoch,
  } = source;

  const hasSession = squatSessionStartedAtMs !== null;
  const sessionStatus: WorkoutSessionStatus =
    workout.status === 'cancelled'
      ? 'cancelled'
      : !hasSession
        ? workout.status === 'ready'
          ? 'ready'
          : 'idle'
        : squatSessionEndedAtMs !== null || workout.status === 'completed'
          ? 'completed'
          : workout.status === 'resting'
            ? 'resting'
            : workout.status === 'paused'
              ? 'paused'
              : 'active';

  const sessionId = hasSession
    ? workoutSessionId ?? `session-${squatSessionStartedAtMs}-${squatSessionEpoch}`
    : null;

  const sessionDurationMs = computeActiveSessionDurationMs(source, nowMs);

  const sessionDurationSec =
    sessionDurationMs !== null ? Number((sessionDurationMs / 1000).toFixed(1)) : null;

  const summary =
    hasSession && sessionDurationMs !== null
      ? computeSquatSessionSummary(squatSnapshot, sessionDurationMs)
      : null;

  const rawFeedback =
    squatSnapshot.liveFeedback[0] ?? squatSnapshot.feedbackHistory[0] ?? null;

  const latestFormFeedback: WorkoutContextFormFeedback | null = rawFeedback
    ? {
        code: rawFeedback.code,
        issue: rawFeedback.issue,
        measurement: rawFeedback.measurement,
        severity: rawFeedback.severity,
        correction: rawFeedback.correction,
      }
    : null;

  const trackingStatus: TrackingStatus | 'camera_disconnected' =
    cameraStatus !== 'active' ? 'camera_disconnected' : poseTelemetry.trackingStatus;
  const trackingConfidence =
    trackingStatus === 'camera_disconnected'
      ? null
      : (source.trackingConfidence ?? poseTelemetry.averageVisibility ?? null);

function extractVerificationContextSummary(
  snapshot: CoachingVerificationSnapshot | null | undefined,
): WorkoutContextVerificationSummary | null {
  if (!snapshot) return null;
  if (snapshot.latestResult) {
    const r = snapshot.latestResult;
    return {
      state: snapshot.state,
      coachingInstruction: r.coachingInstruction,
      metric: r.metric,
      dataSufficiency: r.dataSufficiency,
      baselineCount: r.baselineMeasurementsMs.length,
      postCount: r.postCoachingMeasurementsMs.length,
      baselineMeanSec: r.baselineStats ? Number((r.baselineStats.meanMs / 1000).toFixed(2)) : null,
      postMeanSec: r.postCoachingStats
        ? Number((r.postCoachingStats.meanMs / 1000).toFixed(2))
        : null,
      baselineStdDevSec: r.baselineStats
        ? Number((r.baselineStats.populationStdDevMs / 1000).toFixed(2))
        : null,
      postStdDevSec: r.postCoachingStats
        ? Number((r.postCoachingStats.populationStdDevMs / 1000).toFixed(2))
        : null,
      absoluteChangeMs:
        r.absoluteStdDevChangeMs !== null ? Number(r.absoluteStdDevChangeMs.toFixed(1)) : null,
      percentageReduction:
        r.percentageStdDevReduction !== null ? Number(r.percentageStdDevReduction.toFixed(1)) : null,
      outcome: r.outcome,
      explanation: r.explanation,
      limitations: r.limitations,
    };
  }
  if (snapshot.state === 'idle' && snapshot.baselineSamples.length === 0) {
    return null;
  }
  return {
    state: snapshot.state,
    coachingInstruction: snapshot.activeCoachingEvent?.instruction ?? null,
    metric: 'tempo_consistency',
    dataSufficiency: 'pending',
    baselineCount: snapshot.baselineSamples.length,
    postCount: snapshot.postSamples.length,
    baselineMeanSec: null,
    postMeanSec: null,
    baselineStdDevSec: null,
    postStdDevSec: null,
    absoluteChangeMs: null,
    percentageReduction: null,
    outcome: 'pending',
    explanation: snapshot.activeCoachingEvent
      ? `Collecting post-coaching repetitions (${snapshot.postSamples.length}/3) after "${snapshot.activeCoachingEvent.instruction}".`
      : `Collecting baseline repetitions (${snapshot.baselineSamples.length}/3).`,
    limitations: ['Verification is still collecting samples; final comparison is not available yet.'],
  };
}

  const latestVerification = extractVerificationContextSummary(source.verificationSnapshot);
  const memoryIntent: MemoryRetrievalIntent =
    sessionStatus === 'active' || sessionStatus === 'paused' || sessionStatus === 'resting'
      ? 'coaching'
      : sessionStatus === 'completed' || sessionStatus === 'cancelled'
        ? 'performance'
        : 'workout_prep';
  const trainerMemory = source.trainerMemoryRecords
    ? retrieveRelevantTrainerContext(source.trainerMemoryRecords, memoryIntent)
    : null;

  const exDef = tryGetExerciseDefinition(workout.exerciseId);
  const exerciseId: SupportedExerciseId = exDef?.exerciseId ?? 'bodyweight_squat';
  const isSquat = exerciseId === 'bodyweight_squat';
  const engineSnap = source.engineSnapshot ?? null;
  const validReps = isSquat ? squatSnapshot.validReps : (engineSnap?.validReps ?? 0);
  const incompleteReps = isSquat ? squatSnapshot.incompleteReps : (engineSnap?.incompleteReps ?? 0);
  const holdDurationMs = isSquat ? 0 : (engineSnap?.holdDurationMs ?? workout.holdDurationMs ?? 0);

  return {
    sessionId,
    sessionStatus,
    exerciseId,
    exerciseName: exDef?.displayName ?? formatExerciseName(workout.exerciseId),
    measurementType: workout.measurementType ?? exDef?.measurementType ?? 'repetitions',
    trackingEngineAvailable: exDef?.trackingEngineAvailable ?? true,
    referenceAnimationAvailable: true,
    targetReps: workout.targetReps ?? 10,
    holdTargetSeconds: workout.holdTargetSeconds ?? 30,
    currentSet: workout.currentSet ?? 1,
    restRemainingSeconds: sessionStatus === 'resting' ? (workout.restRemainingSeconds ?? 0) : 0,
    validReps,
    incompleteReps,
    holdDurationMs,
    exerciseMeasurements: isSquat
      ? {
          leftKneeAngleDeg: squatSnapshot.leftKneeAngleDeg,
          rightKneeAngleDeg: squatSnapshot.rightKneeAngleDeg,
          torsoInclinationDeg: squatSnapshot.torsoInclinationDeg,
          currentDepth: squatSnapshot.currentDepth,
        }
      : { ...(engineSnap?.measurements ?? {}) },
    detectedExercise: source.autoRecognition?.detectedLabel ?? null,
    classifierConfidence: source.autoRecognition?.confidence ?? null,
    latestCoachingFeedback: source.coachingLatestEvent?.message ?? rawFeedback?.correction ?? null,
    squatState: squatSnapshot.state,
    currentDepth: isSquat ? squatSnapshot.currentDepth : null,
    averageDepth: isSquat ? (summary?.averageDepth ?? null) : null,
    latestTempo: isSquat ? (squatSnapshot.latestTempo?.notation ?? null) : null,
    averageTempo: isSquat ? (summary?.averageTempoNotation ?? null) : null,
    latestFormFeedback,
    trackingStatus,
    trackingConfidence,
    cameraStatus,
    trackingPaused:
      squatSnapshot.trackingPaused ||
      Boolean(engineSnap?.trackingPaused) ||
      sessionStatus === 'paused' ||
      sessionStatus === 'resting',
    sessionDurationSec,
    sessionSummary: summary,
    latestVerification,
    trainerMemory,
    updatedAtIso: new Date(nowMs).toISOString(),
  };
}

/**
 * Produces a stable deduplication key across meaningful workout context fields.
 */
export function computeWorkoutContextSignature(ctx: WorkoutContext): string {
  const durationBucket =
    ctx.sessionDurationSec !== null ? Math.floor(ctx.sessionDurationSec / 5) : null;
  const restBucket =
    ctx.sessionStatus === 'resting' ? Math.ceil(ctx.restRemainingSeconds / 5) : 0;

  return JSON.stringify({
    sessionId: ctx.sessionId,
    sessionStatus: ctx.sessionStatus,
    exerciseName: ctx.exerciseName,
    targetReps: ctx.targetReps,
    currentSet: ctx.currentSet,
    restBucket,
    validReps: ctx.validReps,
    incompleteReps: ctx.incompleteReps,
    squatState: ctx.squatState,
    currentDepth: ctx.currentDepth,
    averageDepth: ctx.averageDepth,
    latestTempo: ctx.latestTempo,
    averageTempo: ctx.averageTempo,
    latestFeedbackCode: ctx.latestFormFeedback?.code ?? null,
    latestFeedbackMeasurement: ctx.latestFormFeedback?.measurement ?? null,
    trackingStatus: ctx.trackingStatus,
    cameraStatus: ctx.cameraStatus,
    trackingPaused: ctx.trackingPaused,
    verificationState: ctx.latestVerification?.state ?? null,
    verificationOutcome: ctx.latestVerification?.outcome ?? null,
    verificationPostCount: ctx.latestVerification?.postCount ?? 0,
    trainerMemory: ctx.trainerMemory
      ? {
          intent: ctx.trainerMemory.intent,
          confirmedCount: ctx.trainerMemory.confirmedCount,
          relevantConfirmed: ctx.trainerMemory.relevantConfirmed,
        }
      : null,
    durationBucket,
  });
}

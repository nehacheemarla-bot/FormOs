import { create } from 'zustand';
import type { DiagnosticEvent, WorkoutState } from '../types/contracts';
import type { CameraStatus } from '../features/camera/cameraLifecycle';
import type {
  PoseDelegate,
  PoseModelStatus,
  PoseTelemetrySnapshot,
} from '../features/pose/poseMetrics';
import type { SquatLiveSnapshot } from '../engines/squatTypes';
import type { ExerciseEngineSnapshot } from '../engines/exerciseEngineTypes';
import { getExerciseDefinition, isSupportedExerciseId } from '../exercises/exerciseRegistry';
import type { AutoRecognitionSnapshot } from '../ml/autoExerciseRecognizer';
import type {
  CoachingDecisionEvent,
  CoachingSessionStats,
} from '../engines/coachingTypes';
import type {
  CoachingDeliveryRecord,
  CoachingVerificationSnapshot,
} from '../engines/coachingVerificationTypes';
import type { TrainerMemoryRecord } from '../engines/trainerMemoryTypes';
import { defaultTrainerMemoryStorage } from '../services/trainerMemoryStorage';
import {
  computeRestRemainingSeconds,
  DEFAULT_REST_SECONDS,
  MAX_REST_SECONDS,
  validateCancelWorkout,
  validateEndWorkout,
  validateExtendRest,
  validatePauseWorkout,
  validateResumeWorkout,
  validateSkipRest,
  validateStartRest,
  type SessionCompletionClassification,
} from '../engines/workoutLifecycle';
import type { WorkoutContext } from '../features/agent/workoutContext';
import {
  WorkoutRecommendationSchema,
  type WorkoutRecommendation,
} from '../../server/recommendationTypes';
import {
  loadTargetRepsPreference,
  saveTargetRepsPreference,
} from '../services/recommendationStorage';
import {
  LEGACY_SPOKEN_COACHING_STORAGE_KEY,
  resolveScopedStorageKey,
  USER_DATA_DOMAIN,
} from '../services/userStorageScope';
import type {
  VoiceConnectionState,
  VoiceErrorInfo,
  VoiceTranscriptEntry,
} from '../features/voice/voiceTypes';

export type AgentActivityState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'requesting_action'
  | 'confirming_action'
  | 'executing_action'
  | 'action_completed'
  | 'action_failed';

export interface PendingConfirmationSummary {
  id: string;
  toolName: string;
  summary: string;
  expiresAtMs: number;
}

export interface AgentToolLogEntry {
  id: string;
  toolName: string;
  success: boolean;
  message: string;
  code?: string;
  timestampIso: string;
}

export interface ServerHealthStatus {
  status: 'unknown' | 'ok' | 'unreachable';
  geminiConfigured: boolean;
  checkedAtIso: string | null;
  error?: string;
}

export interface PoseEngineState {
  modelStatus: PoseModelStatus;
  delegate: PoseDelegate | null;
  error?: string;
}

export const initialSquatSnapshot: SquatLiveSnapshot = {
  state: 'idle',
  landmarkSpace: null,
  validReps: 0,
  incompleteReps: 0,
  totalAttempts: 0,
  leftKneeAngleDeg: null,
  rightKneeAngleDeg: null,
  smoothedKneeAngleDeg: null,
  leftHipAngleDeg: null,
  rightHipAngleDeg: null,
  torsoInclinationDeg: null,
  hipDisplacementImage: null,
  currentDepth: null,
  currentRepElapsedMs: 0,
  latestTempo: null,
  completedReps: [],
  liveFeedback: [],
  feedbackHistory: [],
  trackingPaused: false,
};

export const initialVerificationSnapshot: CoachingVerificationSnapshot = {
  state: 'idle',
  sessionId: null,
  exerciseId: 'bodyweight_squat',
  setNumber: 1,
  baselineSamples: [],
  postSamples: [],
  activeCoachingEvent: null,
  latestResult: null,
  history: [],
  lastInterruptionReason: null,
};

export interface WorkoutCompletionOutcome {
  sessionId: string;
  status: SessionCompletionClassification;
  validReps: number;
  targetReps: number;
  persisted: boolean;
  reason?: string | null;
}

interface AppStoreState {
  phase: string;
  workout: WorkoutState;
  serverHealth: ServerHealthStatus;
  cameraStatus: CameraStatus;
  poseEngine: PoseEngineState;
  poseTelemetry: PoseTelemetrySnapshot;
  trackingConfidence: number | null;
  squatSnapshot: SquatLiveSnapshot;
  engineSnapshot: ExerciseEngineSnapshot | null;
  autoRecognition: AutoRecognitionSnapshot;
  lowPerformance3DMode: boolean;
  workoutSessionId: string | null;
  squatSessionStartedAtMs: number | null;
  squatSessionEndedAtMs: number | null;
  squatSessionEpoch: number;
  pausedAtMs: number | null;
  pausedAccumulatedMs: number;
  pauseReason: string | null;
  restStartedAtMs: number | null;
  restEndsAtMs: number | null;
  restTotalSeconds: number;
  restReason: string | null;
  currentSessionNotes: string[];
  lastSavedSessionId: string | null;
  lastCompletionOutcome: WorkoutCompletionOutcome | null;
  voiceStatus: VoiceConnectionState;
  voiceError: VoiceErrorInfo | null;
  voiceTranscript: VoiceTranscriptEntry[];
  agentActivity: AgentActivityState;
  pendingConfirmation: PendingConfirmationSummary | null;
  toolLogs: AgentToolLogEntry[];
  coachingEnabled: boolean;
  spokenCoachingEnabled: boolean;
  coachingLatestEvent: CoachingDecisionEvent | null;
  lastSpokenCoachingEvent: CoachingDecisionEvent | null;
  coachingHistory: CoachingDecisionEvent[];
  coachingPriority: number | null;
  coachingStats: CoachingSessionStats;
  coachingDeliveries: CoachingDeliveryRecord[];
  verificationSnapshot: CoachingVerificationSnapshot;
  trainerMemoryRecords: TrainerMemoryRecord[];
  memoryRevision: number;
  lastPublishedWorkoutContext: WorkoutContext | null;
  lastContextPublishedAtIso: string | null;
  recommendationRevision: number;
  diagnostics: DiagnosticEvent[];
  setServerHealth: (health: ServerHealthStatus) => void;
  setCameraStatus: (status: CameraStatus) => void;
  setPoseEngine: (engine: PoseEngineState) => void;
  setPoseTelemetry: (telemetry: PoseTelemetrySnapshot) => void;
  setSquatSnapshot: (snapshot: SquatLiveSnapshot) => void;
  setEngineSnapshot: (snapshot: ExerciseEngineSnapshot | null) => void;
  selectExercise: (exerciseId: string, forceInterrupt?: boolean) => boolean;
  setTargetReps: (targetReps: number) => void;
  setHoldTargetSeconds: (seconds: number) => void;
  setAutoRecognition: (snapshot: AutoRecognitionSnapshot) => void;
  setLowPerformance3DMode: (enabled: boolean) => void;
  startSquatSessionIfIdle: (nowMs: number) => void;
  prepareWorkoutSession: () => boolean;
  disarmReadyWorkout: () => boolean;
  startWorkoutSession: (nowMs: number) => string;
  pauseWorkoutSession: (nowMs: number, reason?: string) => boolean;
  resumeWorkoutSession: (nowMs: number) => boolean;
  startRestSession: (nowMs: number, seconds?: number, reason?: string) => boolean;
  extendRestSession: (nowMs: number, additionalSeconds: number) => boolean;
  skipRestSession: (nowMs: number) => boolean;
  tickRestTimer: (nowMs: number) => { remainingSeconds: number; autoResumed: boolean };
  endSquatSession: (nowMs: number) => void;
  cancelWorkoutSession: (nowMs: number, reason?: string) => boolean;
  resetSquatSession: (nowMs: number) => void;
  attachCurrentSessionNote: (note: string) => void;
  markSessionSaved: (sessionId: string) => void;
  setLastCompletionOutcome: (outcome: WorkoutCompletionOutcome | null) => void;
  applyApprovedWorkoutTarget: (
    recommendation: WorkoutRecommendation,
    maxSafeTarget?: number,
  ) => boolean;
  bumpRecommendationRevision: () => void;
  setVoiceStatus: (status: VoiceConnectionState) => void;
  setVoiceError: (error: VoiceErrorInfo | null) => void;
  setVoiceTranscript: (entries: VoiceTranscriptEntry[]) => void;
  setAgentActivity: (activity: AgentActivityState) => void;
  setPendingConfirmation: (pending: PendingConfirmationSummary | null) => void;
  addToolLog: (entry: Omit<AgentToolLogEntry, 'id' | 'timestampIso'>) => void;
  setCoachingEnabled: (enabled: boolean) => void;
  setSpokenCoachingEnabled: (enabled: boolean) => void;
  recordCoachingEvent: (event: CoachingDecisionEvent, stats: CoachingSessionStats) => void;
  updateCoachingEventDeliveryStatus: (
    eventId: string,
    spokenDeliveryState: NonNullable<CoachingDecisionEvent['spokenDeliveryState']>,
    deliveryProvider: NonNullable<CoachingDecisionEvent['deliveryProvider']>,
  ) => void;
  setLastSpokenCoachingEvent: (event: CoachingDecisionEvent | null) => void;
  resetCoachingState: () => void;
  setVerificationSnapshot: (snapshot: CoachingVerificationSnapshot) => void;
  recordCoachingDelivery: (delivery: CoachingDeliveryRecord) => void;
  resetVerificationState: () => void;
  setTrainerMemoryRecords: (records: TrainerMemoryRecord[]) => void;
  bumpMemoryRevision: () => void;
  switchUserAccountScope: (userId: string | null) => void;
  setLastPublishedWorkoutContext: (context: WorkoutContext | null) => void;
  addDiagnostic: (event: Omit<DiagnosticEvent, 'id' | 'timestampIso'>) => void;
}

const initialWorkoutState: WorkoutState = {
  status: 'idle',
  exerciseId: 'bodyweight_squat',
  measurementType: 'repetitions',
  currentSet: 1,
  targetReps: loadTargetRepsPreference(),
  holdTargetSeconds: 30,
  completedReps: 0,
  holdDurationMs: 0,
  restRemainingSeconds: 0,
  startedAtIso: null,
  elapsedSeconds: 0,
};

const initialAutoRecognition: AutoRecognitionSnapshot = {
  modelStatus: 'not_loaded',
  modelVersion: null,
  statusMessage: 'Classifier not loaded (manual exercise selection active).',
  detectedLabel: null,
  stableSuggestedExercise: null,
  confidence: null,
  rejectedLowConfidence: false,
  rejectedAsIdle: false,
  updatedAtMs: null,
};

const initialPoseTelemetry: PoseTelemetrySnapshot = {
  detectedPeople: 0,
  averageVisibility: null,
  fps: 0,
  inferenceMs: 0,
  trackingStatus: 'idle',
};

const SPOKEN_COACHING_STORAGE_KEY = LEGACY_SPOKEN_COACHING_STORAGE_KEY;

export function loadSpokenCoachingPreference(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) {
    return true;
  }
  try {
    const raw = window.localStorage.getItem(
      resolveScopedStorageKey(USER_DATA_DOMAIN.spokenCoachingEnabled),
    );
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function saveSpokenCoachingPreference(enabled: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(
      resolveScopedStorageKey(USER_DATA_DOMAIN.spokenCoachingEnabled) ||
        SPOKEN_COACHING_STORAGE_KEY,
      enabled ? 'true' : 'false',
    );
  } catch {
    // Ignore storage write errors for UI preference.
  }
}

const initialCoachingStats: CoachingSessionStats = {
  totalEvents: 0,
  correctionsCount: 0,
  reinforcementsCount: 0,
  milestonesCount: 0,
  improvementsDetected: 0,
  deteriorationsDetected: 0,
};

export const useAppStore = create<AppStoreState>((set) => ({
  phase: 'Phase 3F — Persistent Personalized Trainer Memory',
  workout: initialWorkoutState,
  serverHealth: {
    status: 'unknown',
    geminiConfigured: false,
    checkedAtIso: null,
  },
  cameraStatus: 'idle',
  poseEngine: {
    modelStatus: 'uninitialized',
    delegate: null,
  },
  poseTelemetry: initialPoseTelemetry,
  trackingConfidence: null,
  squatSnapshot: initialSquatSnapshot,
  engineSnapshot: null,
  autoRecognition: initialAutoRecognition,
  lowPerformance3DMode: false,
  workoutSessionId: null,
  squatSessionStartedAtMs: null,
  squatSessionEndedAtMs: null,
  squatSessionEpoch: 0,
  pausedAtMs: null,
  pausedAccumulatedMs: 0,
  pauseReason: null,
  restStartedAtMs: null,
  restEndsAtMs: null,
  restTotalSeconds: 0,
  restReason: null,
  currentSessionNotes: [],
  lastSavedSessionId: null,
  lastCompletionOutcome: null,
  voiceStatus: 'disconnected',
  voiceError: null,
  voiceTranscript: [],
  agentActivity: 'idle',
  pendingConfirmation: null,
  toolLogs: [],
  coachingEnabled: true,
  spokenCoachingEnabled: loadSpokenCoachingPreference(),
  coachingLatestEvent: null,
  lastSpokenCoachingEvent: null,
  coachingHistory: [],
  coachingPriority: null,
  coachingStats: initialCoachingStats,
  coachingDeliveries: [],
  verificationSnapshot: initialVerificationSnapshot,
  trainerMemoryRecords: defaultTrainerMemoryStorage.loadRecords(),
  memoryRevision: 0,
  lastPublishedWorkoutContext: null,
  lastContextPublishedAtIso: null,
  recommendationRevision: 0,
  diagnostics: [
    {
      id: 'init-3c2',
      timestampIso: new Date().toISOString(),
      subsystem: 'environment',
      level: 'info',
      message: 'Phase 3C.2 real-time voice coaching store initialized.',
    },
  ],
  setServerHealth: (serverHealth) => set({ serverHealth }),
  setCameraStatus: (cameraStatus) => set({ cameraStatus }),
  setPoseEngine: (poseEngine) => set({ poseEngine }),
  setPoseTelemetry: (poseTelemetry) =>
    set({
      poseTelemetry,
      trackingConfidence: poseTelemetry.averageVisibility,
    }),
  setSquatSnapshot: (squatSnapshot) =>
    set((state) => ({
      squatSnapshot,
      workout:
        state.workout.exerciseId === 'bodyweight_squat'
          ? {
              ...state.workout,
              completedReps: squatSnapshot.validReps,
            }
          : state.workout,
    })),
  setEngineSnapshot: (engineSnapshot) =>
    set((state) => ({
      engineSnapshot,
      workout: engineSnapshot
        ? {
            ...state.workout,
            completedReps: engineSnapshot.validReps,
            holdDurationMs: engineSnapshot.holdDurationMs,
          }
        : state.workout,
    })),
  selectExercise: (exerciseId, forceInterrupt = false) => {
    if (!isSupportedExerciseId(exerciseId)) {
      return false;
    }
    let changed = false;
    set((state) => {
      const isActiveWorkout =
        state.workout.status === 'active' ||
        state.workout.status === 'paused' ||
        state.workout.status === 'resting';
      if (isActiveWorkout && !forceInterrupt) {
        return state;
      }
      const def = getExerciseDefinition(exerciseId);
      changed = true;
      return {
        engineSnapshot: null,
        squatSnapshot: initialSquatSnapshot,
        workout: {
          ...state.workout,
          exerciseId,
          measurementType: def.measurementType,
          completedReps: 0,
          holdDurationMs: 0,
          ...(isActiveWorkout ? { status: state.cameraStatus === 'active' ? 'ready' : 'idle', startedAtIso: null, elapsedSeconds: 0 } : {}),
        },
        ...(isActiveWorkout
          ? {
              workoutSessionId: null,
              squatSessionStartedAtMs: null,
              squatSessionEndedAtMs: null,
              pausedAtMs: null,
              pausedAccumulatedMs: 0,
              restStartedAtMs: null,
              restEndsAtMs: null,
              restTotalSeconds: 0,
            }
          : {}),
      };
    });
    return changed;
  },
  setTargetReps: (targetReps) => {
    const safe = Math.max(1, Math.min(100, Math.round(targetReps)));
    set((state) => {
      if (
        state.workout.status === 'active' ||
        state.workout.status === 'paused' ||
        state.workout.status === 'resting'
      ) {
        return state;
      }
      saveTargetRepsPreference(safe, 1, 100);
      return {
        workout: {
          ...state.workout,
          targetReps: safe,
        },
      };
    });
  },
  setHoldTargetSeconds: (seconds) => {
    const safe = Math.max(10, Math.min(300, Math.round(seconds)));
    set((state) => {
      if (
        state.workout.status === 'active' ||
        state.workout.status === 'paused' ||
        state.workout.status === 'resting'
      ) {
        return state;
      }
      return {
        workout: {
          ...state.workout,
          holdTargetSeconds: safe,
        },
      };
    });
  },
  setAutoRecognition: (autoRecognition) => set({ autoRecognition }),
  setLowPerformance3DMode: (lowPerformance3DMode) => set({ lowPerformance3DMode }),
  prepareWorkoutSession: () => {
    let changed = false;
    set((state) => {
      if (state.cameraStatus !== 'active' || state.poseEngine.modelStatus === 'error') {
        return state;
      }
      if (state.workout.status !== 'idle') {
        return state;
      }
      changed = true;
      return {
        workout: {
          ...state.workout,
          status: 'ready',
          restRemainingSeconds: 0,
        },
      };
    });
    return changed;
  },
  disarmReadyWorkout: () => {
    let changed = false;
    set((state) => {
      if (state.workout.status !== 'ready') {
        return state;
      }
      changed = true;
      return {
        workout: {
          ...state.workout,
          status: 'idle',
        },
      };
    });
    return changed;
  },
  startSquatSessionIfIdle: (nowMs) =>
    set((state) => {
      if (state.squatSessionStartedAtMs !== null && state.squatSessionEndedAtMs === null) {
        return state;
      }
      if (state.squatSessionEndedAtMs !== null) {
        return state;
      }
      const sessionId = `session-${nowMs}-${state.squatSessionEpoch}`;
      return {
        workoutSessionId: sessionId,
        squatSessionStartedAtMs: nowMs,
        squatSessionEndedAtMs: null,
        pausedAtMs: null,
        pausedAccumulatedMs: 0,
        pauseReason: null,
        restStartedAtMs: null,
        restEndsAtMs: null,
        restTotalSeconds: 0,
        restReason: null,
        lastCompletionOutcome: null,
        currentSessionNotes: [],
        workout: {
          ...state.workout,
          status: 'active',
          currentSet: 1,
          restRemainingSeconds: 0,
          startedAtIso: new Date(nowMs).toISOString(),
        },
      };
    }),
  startWorkoutSession: (nowMs) => {
    let createdId = '';
    set((state) => {
      const nextEpoch = state.squatSessionEpoch + 1;
      createdId = `session-${nowMs}-${nextEpoch}`;
      return {
        squatSnapshot: initialSquatSnapshot,
        engineSnapshot: null,
        workoutSessionId: createdId,
        squatSessionStartedAtMs: nowMs,
        squatSessionEndedAtMs: null,
        squatSessionEpoch: nextEpoch,
        pausedAtMs: null,
        pausedAccumulatedMs: 0,
        pauseReason: null,
        restStartedAtMs: null,
        restEndsAtMs: null,
        restTotalSeconds: 0,
        restReason: null,
        currentSessionNotes: [],
        lastSavedSessionId: null,
        lastCompletionOutcome: null,
        coachingLatestEvent: null,
        lastSpokenCoachingEvent: null,
        coachingHistory: [],
        coachingPriority: null,
        coachingStats: initialCoachingStats,
        coachingDeliveries: [],
        verificationSnapshot: {
          ...initialVerificationSnapshot,
          state: 'collecting_baseline',
          sessionId: createdId,
          exerciseId: state.workout.exerciseId,
          setNumber: 1,
        },
        workout: {
          ...state.workout,
          status: 'active',
          currentSet: 1,
          completedReps: 0,
          holdDurationMs: 0,
          restRemainingSeconds: 0,
          elapsedSeconds: 0,
          startedAtIso: new Date(nowMs).toISOString(),
        },
      };
    });
    return createdId;
  },
  pauseWorkoutSession: (nowMs, reason) => {
    let changed = false;
    set((state) => {
      const check = validatePauseWorkout(state.workout.status, state.squatSessionStartedAtMs !== null);
      if (!check.ok) {
        return state;
      }
      changed = true;
      const pauseAnchor = state.workout.status === 'resting' && state.pausedAtMs !== null ? state.pausedAtMs : nowMs;
      return {
        pausedAtMs: pauseAnchor,
        pauseReason: reason ?? null,
        restStartedAtMs: null,
        restEndsAtMs: null,
        restTotalSeconds: 0,
        restReason: null,
        workout: {
          ...state.workout,
          status: 'paused',
          restRemainingSeconds: 0,
        },
      };
    });
    return changed;
  },
  resumeWorkoutSession: (nowMs) => {
    let changed = false;
    set((state) => {
      const check = validateResumeWorkout(state.workout.status, state.squatSessionStartedAtMs !== null);
      if (!check.ok) {
        return state;
      }
      changed = true;
      const wasResting = state.workout.status === 'resting';
      const pauseDelta = state.pausedAtMs !== null ? Math.max(0, nowMs - state.pausedAtMs) : 0;
      return {
        pausedAtMs: null,
        pausedAccumulatedMs: state.pausedAccumulatedMs + pauseDelta,
        pauseReason: null,
        restStartedAtMs: null,
        restEndsAtMs: null,
        restTotalSeconds: 0,
        restReason: null,
        workout: {
          ...state.workout,
          status: 'active',
          currentSet: wasResting ? state.workout.currentSet + 1 : state.workout.currentSet,
          restRemainingSeconds: 0,
        },
      };
    });
    return changed;
  },
  startRestSession: (nowMs, seconds = DEFAULT_REST_SECONDS, reason) => {
    let changed = false;
    set((state) => {
      const check = validateStartRest(
        state.workout.status,
        state.squatSessionStartedAtMs !== null,
        seconds,
      );
      if (!check.ok) {
        return state;
      }
      changed = true;
      const pauseAnchor = state.workout.status === 'paused' && state.pausedAtMs !== null ? state.pausedAtMs : nowMs;
      return {
        pausedAtMs: pauseAnchor,
        pauseReason: null,
        restStartedAtMs: nowMs,
        restEndsAtMs: nowMs + seconds * 1000,
        restTotalSeconds: seconds,
        restReason: reason ?? null,
        workout: {
          ...state.workout,
          status: 'resting',
          restRemainingSeconds: seconds,
        },
      };
    });
    return changed;
  },
  extendRestSession: (nowMs, additionalSeconds) => {
    let changed = false;
    set((state) => {
      const check = validateExtendRest(state.workout.status, additionalSeconds);
      if (!check.ok || state.restEndsAtMs === null) {
        return state;
      }
      changed = true;
      const maxEndMs = nowMs + MAX_REST_SECONDS * 1000;
      const baseEndMs = Math.max(nowMs, state.restEndsAtMs);
      const nextEndsAtMs = Math.min(maxEndMs, baseEndMs + additionalSeconds * 1000);
      const nextRemaining = computeRestRemainingSeconds(nextEndsAtMs, nowMs);
      return {
        restEndsAtMs: nextEndsAtMs,
        restTotalSeconds: Math.min(MAX_REST_SECONDS, state.restTotalSeconds + additionalSeconds),
        workout: {
          ...state.workout,
          restRemainingSeconds: nextRemaining,
        },
      };
    });
    return changed;
  },
  skipRestSession: (nowMs) => {
    let changed = false;
    set((state) => {
      const check = validateSkipRest(state.workout.status);
      if (!check.ok) {
        return state;
      }
      changed = true;
      const pauseDelta = state.pausedAtMs !== null ? Math.max(0, nowMs - state.pausedAtMs) : 0;
      return {
        pausedAtMs: null,
        pausedAccumulatedMs: state.pausedAccumulatedMs + pauseDelta,
        restStartedAtMs: null,
        restEndsAtMs: null,
        restTotalSeconds: 0,
        restReason: null,
        workout: {
          ...state.workout,
          status: 'active',
          currentSet: state.workout.currentSet + 1,
          restRemainingSeconds: 0,
        },
      };
    });
    return changed;
  },
  tickRestTimer: (nowMs) => {
    let remainingSeconds = 0;
    let autoResumed = false;
    set((state) => {
      if (state.workout.status !== 'resting' || state.restEndsAtMs === null) {
        return state;
      }
      remainingSeconds = computeRestRemainingSeconds(state.restEndsAtMs, nowMs);
      if (remainingSeconds > 0) {
        if (remainingSeconds === state.workout.restRemainingSeconds) {
          return state;
        }
        return {
          workout: {
            ...state.workout,
            restRemainingSeconds: remainingSeconds,
          },
        };
      }
      autoResumed = true;
      const pauseDelta = state.pausedAtMs !== null ? Math.max(0, nowMs - state.pausedAtMs) : 0;
      return {
        pausedAtMs: null,
        pausedAccumulatedMs: state.pausedAccumulatedMs + pauseDelta,
        restStartedAtMs: null,
        restEndsAtMs: null,
        restTotalSeconds: 0,
        restReason: null,
        workout: {
          ...state.workout,
          status: 'active',
          currentSet: state.workout.currentSet + 1,
          restRemainingSeconds: 0,
        },
      };
    });
    return { remainingSeconds, autoResumed };
  },
  endSquatSession: (nowMs) =>
    set((state) => {
      const check = validateEndWorkout(state.workout.status, state.squatSessionStartedAtMs !== null);
      if (!check.ok && state.workout.status === 'completed') {
        return state;
      }
      const pauseDelta =
        (state.workout.status === 'paused' || state.workout.status === 'resting') &&
        state.pausedAtMs !== null
          ? Math.max(0, nowMs - state.pausedAtMs)
          : 0;
      const nextAccumulated = state.pausedAccumulatedMs + pauseDelta;
      const activeDurationMs =
        state.squatSessionStartedAtMs !== null
          ? Math.max(0, nowMs - state.squatSessionStartedAtMs - nextAccumulated)
          : 0;
      return {
        squatSessionEndedAtMs: state.squatSessionEndedAtMs ?? nowMs,
        pausedAtMs: null,
        pausedAccumulatedMs: nextAccumulated,
        restStartedAtMs: null,
        restEndsAtMs: null,
        restTotalSeconds: 0,
        restReason: null,
        workout: {
          ...state.workout,
          status: 'completed',
          restRemainingSeconds: 0,
          elapsedSeconds: Math.round(activeDurationMs / 1000),
        },
      };
    }),
  cancelWorkoutSession: (nowMs, reason) => {
    let changed = false;
    set((state) => {
      const check = validateCancelWorkout(state.workout.status);
      if (!check.ok) {
        return state;
      }
      changed = true;
      const pauseDelta =
        (state.workout.status === 'paused' || state.workout.status === 'resting') &&
        state.pausedAtMs !== null
          ? Math.max(0, nowMs - state.pausedAtMs)
          : 0;
      const nextAccumulated = state.pausedAccumulatedMs + pauseDelta;
      const activeDurationMs =
        state.squatSessionStartedAtMs !== null
          ? Math.max(0, nowMs - state.squatSessionStartedAtMs - nextAccumulated)
          : 0;
      return {
        squatSessionEndedAtMs: state.squatSessionEndedAtMs ?? nowMs,
        pausedAtMs: null,
        pausedAccumulatedMs: nextAccumulated,
        pauseReason: reason ?? null,
        restStartedAtMs: null,
        restEndsAtMs: null,
        restTotalSeconds: 0,
        restReason: null,
        workout: {
          ...state.workout,
          status: 'cancelled',
          restRemainingSeconds: 0,
          elapsedSeconds: Math.round(activeDurationMs / 1000),
        },
      };
    });
    return changed;
  },
  resetSquatSession: (_nowMs) =>
    set((state) => {
      const nextEpoch = state.squatSessionEpoch + 1;
      const nextStatus =
        state.cameraStatus === 'active' && state.poseEngine.modelStatus !== 'error'
          ? 'ready'
          : 'idle';
      return {
        squatSnapshot: initialSquatSnapshot,
        engineSnapshot: null,
        workoutSessionId: null,
        squatSessionStartedAtMs: null,
        squatSessionEndedAtMs: null,
        squatSessionEpoch: nextEpoch,
        pausedAtMs: null,
        pausedAccumulatedMs: 0,
        pauseReason: null,
        restStartedAtMs: null,
        restEndsAtMs: null,
        restTotalSeconds: 0,
        restReason: null,
        currentSessionNotes: [],
        lastSavedSessionId: null,
        lastCompletionOutcome: null,
        coachingLatestEvent: null,
        lastSpokenCoachingEvent: null,
        coachingHistory: [],
        coachingPriority: null,
        coachingStats: initialCoachingStats,
        coachingDeliveries: [],
        verificationSnapshot: initialVerificationSnapshot,
        workout: {
          ...state.workout,
          status: nextStatus,
          currentSet: 1,
          completedReps: 0,
          holdDurationMs: 0,
          restRemainingSeconds: 0,
          elapsedSeconds: 0,
          startedAtIso: null,
        },
      };
    }),
  attachCurrentSessionNote: (note) =>
    set((state) => ({
      currentSessionNotes: [...state.currentSessionNotes, note],
    })),
  markSessionSaved: (lastSavedSessionId) => set({ lastSavedSessionId }),
  setLastCompletionOutcome: (lastCompletionOutcome) => set({ lastCompletionOutcome }),
  applyApprovedWorkoutTarget: (recommendation, maxSafeTarget = 50) => {
    const parsed = WorkoutRecommendationSchema.safeParse(recommendation);
    if (!parsed.success) {
      return false;
    }
    const rec = parsed.data;
    if (!rec.requiresUserApproval || rec.recommendationStatus !== 'pending_approval') {
      return false;
    }
    const ceiling = Math.max(5, Math.min(50, Math.floor(maxSafeTarget)));
    if (rec.suggestedRepTarget < 1 || rec.suggestedRepTarget > ceiling) {
      return false;
    }
    saveTargetRepsPreference(rec.suggestedRepTarget, 1, ceiling);
    set((state) => ({
      workout: {
        ...state.workout,
        targetReps: rec.suggestedRepTarget,
      },
      recommendationRevision: state.recommendationRevision + 1,
      diagnostics: [
        {
          id: `diag-${Date.now()}-${state.diagnostics.length}`,
          timestampIso: new Date().toISOString(),
          subsystem: 'tools' as const,
          level: 'info' as const,
          message: `Approved workout target update: ${rec.suggestedRepTarget} reps (${rec.recommendationCategory}).`,
        },
        ...state.diagnostics,
      ].slice(0, 50),
    }));
    return true;
  },
  bumpRecommendationRevision: () =>
    set((state) => ({
      recommendationRevision: state.recommendationRevision + 1,
    })),
  setVoiceStatus: (voiceStatus) => set({ voiceStatus }),
  setVoiceError: (voiceError) => set({ voiceError }),
  setVoiceTranscript: (voiceTranscript) => set({ voiceTranscript }),
  setAgentActivity: (agentActivity) => set({ agentActivity }),
  setPendingConfirmation: (pendingConfirmation) => set({ pendingConfirmation }),
  addToolLog: (entry) =>
    set((state) => ({
      toolLogs: [
        {
          ...entry,
          id: `tool-${Date.now()}-${state.toolLogs.length}`,
          timestampIso: new Date().toISOString(),
        },
        ...state.toolLogs,
      ].slice(0, 25),
    })),
  setCoachingEnabled: (coachingEnabled) => set({ coachingEnabled }),
  setSpokenCoachingEnabled: (spokenCoachingEnabled) => {
    saveSpokenCoachingPreference(spokenCoachingEnabled);
    set({ spokenCoachingEnabled });
  },
  recordCoachingEvent: (event, coachingStats) =>
    set((state) => ({
      coachingLatestEvent: event,
      coachingPriority: event.priority,
      coachingHistory: [event, ...state.coachingHistory].slice(0, 60),
      coachingStats,
    })),
  updateCoachingEventDeliveryStatus: (eventId, spokenDeliveryState, deliveryProvider) =>
    set((state) => {
      const legacyStatus: CoachingDecisionEvent['spokenDeliveryStatus'] =
        spokenDeliveryState === 'completed' || spokenDeliveryState === 'playing'
          ? 'delivered'
          : spokenDeliveryState === 'queued'
            ? 'queued'
            : spokenDeliveryState === 'failed'
              ? 'failed'
              : 'skipped';
      const patch = (ev: CoachingDecisionEvent): CoachingDecisionEvent =>
        ev.id === eventId
          ? {
              ...ev,
              spokenDeliveryState,
              deliveryProvider,
              spokenDeliveryStatus: legacyStatus,
            }
          : ev;
      return {
        coachingLatestEvent: state.coachingLatestEvent ? patch(state.coachingLatestEvent) : null,
        coachingHistory: state.coachingHistory.map(patch),
      };
    }),
  setLastSpokenCoachingEvent: (lastSpokenCoachingEvent) => set({ lastSpokenCoachingEvent }),
  resetCoachingState: () =>
    set({
      coachingLatestEvent: null,
      lastSpokenCoachingEvent: null,
      coachingPriority: null,
      coachingHistory: [],
      coachingStats: initialCoachingStats,
    }),
  setVerificationSnapshot: (verificationSnapshot) => set({ verificationSnapshot }),
  recordCoachingDelivery: (delivery) =>
    set((state) => {
      const exists = state.coachingDeliveries.some(
        (d) =>
          d.eventId === delivery.eventId &&
          d.stage === delivery.stage &&
          d.channel === delivery.channel,
      );
      if (exists) {
        return state;
      }
      return {
        coachingDeliveries: [delivery, ...state.coachingDeliveries].slice(0, 60),
      };
    }),
  resetVerificationState: () =>
    set({
      coachingDeliveries: [],
      verificationSnapshot: initialVerificationSnapshot,
    }),
  setTrainerMemoryRecords: (trainerMemoryRecords) =>
    set((state) => ({
      trainerMemoryRecords,
      memoryRevision: state.memoryRevision + 1,
    })),
  bumpMemoryRevision: () =>
    set((state) => ({
      memoryRevision: state.memoryRevision + 1,
    })),
  switchUserAccountScope: (userId) =>
    set((state) => {
      const nextTargetReps = loadTargetRepsPreference();
      const nextSpokenEnabled = loadSpokenCoachingPreference();
      const nextMemoryRecords = defaultTrainerMemoryStorage.loadRecords();
      return {
        workout: {
          ...initialWorkoutState,
          targetReps: nextTargetReps,
        },
        cameraStatus: 'idle',
        poseTelemetry: initialPoseTelemetry,
        trackingConfidence: null,
        squatSnapshot: initialSquatSnapshot,
        engineSnapshot: null,
        autoRecognition: initialAutoRecognition,
        workoutSessionId: null,
        squatSessionStartedAtMs: null,
        squatSessionEndedAtMs: null,
        squatSessionEpoch: state.squatSessionEpoch + 1,
        pausedAtMs: null,
        pausedAccumulatedMs: 0,
        pauseReason: null,
        restStartedAtMs: null,
        restEndsAtMs: null,
        restTotalSeconds: 0,
        restReason: null,
        currentSessionNotes: [],
        lastSavedSessionId: null,
        lastCompletionOutcome: null,
        voiceStatus: 'disconnected',
        voiceError: null,
        voiceTranscript: [],
        agentActivity: 'idle',
        pendingConfirmation: null,
        toolLogs: [],
        spokenCoachingEnabled: nextSpokenEnabled,
        coachingLatestEvent: null,
        lastSpokenCoachingEvent: null,
        coachingHistory: [],
        coachingPriority: null,
        coachingStats: initialCoachingStats,
        coachingDeliveries: [],
        verificationSnapshot: initialVerificationSnapshot,
        trainerMemoryRecords: nextMemoryRecords,
        memoryRevision: state.memoryRevision + 1,
        recommendationRevision: state.recommendationRevision + 1,
        lastPublishedWorkoutContext: null,
        lastContextPublishedAtIso: null,
        diagnostics: [
          {
            id: `diag-scope-${Date.now()}`,
            timestampIso: new Date().toISOString(),
            subsystem: 'environment' as const,
            level: 'info' as const,
            message: userId
              ? `Switched storage & runtime scope to user ${userId}.`
              : 'Cleared user-specific runtime state after sign-out.',
          },
          ...state.diagnostics,
        ].slice(0, 50),
      };
    }),
  setLastPublishedWorkoutContext: (lastPublishedWorkoutContext) =>
    set({
      lastPublishedWorkoutContext,
      lastContextPublishedAtIso: lastPublishedWorkoutContext?.updatedAtIso ?? null,
    }),
  addDiagnostic: (event) =>
    set((state) => ({
      diagnostics: [
        {
          ...event,
          id: `diag-${Date.now()}-${state.diagnostics.length}`,
          timestampIso: new Date().toISOString(),
        },
        ...state.diagnostics,
      ].slice(0, 50),
    })),
}));

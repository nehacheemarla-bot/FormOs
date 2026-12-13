import { finalizePendingVerificationOnSessionEnd } from '../../engines/coachingVerificationEngine';
import { formatPreferenceValue, resolveEffectiveRestSeconds } from '../../engines/trainerMemoryEngine';
import type { TrainerMemoryCategory } from '../../engines/trainerMemoryTypes';
import {
  isSupportedExerciseId,
} from '../../exercises/exerciseRegistry';
import type { SupportedExerciseId } from '../../exercises/exerciseTypes';
import {
  DEFAULT_REST_SECONDS,
  validateCancelWorkout,
  validateEndWorkout,
  validateExtendRest,
  validatePauseWorkout,
  validateResumeWorkout,
  validateSkipRest,
  validateStartRest,
  validateStartWorkout,
} from '../../engines/workoutLifecycle';
import { defaultRecommendationStorage, type RecommendationStorageAdapter } from '../../services/recommendationStorage';
import {
  defaultTrainerMemoryStorage,
  deleteTrainerPreferenceFromStorage,
  resolvePendingSuggestionInStorage,
  saveConfirmedPreferenceToStorage,
  type MemoryActionResult,
  type TrainerMemoryStorageAdapter,
} from '../../services/trainerMemoryStorage';
import {
  defaultWorkoutStorage,
  persistCompletedSquatSession,
  type StoredRecommendationDecisionRef,
  type WorkoutStorageAdapter,
} from '../../services/workoutStorage';
import { useAppStore } from '../../stores/appStore';
import { computeActiveSessionDurationMs } from './workoutContext';

export interface UnifiedLifecycleActionDeps {
  getState?: () => ReturnType<typeof useAppStore.getState>;
  storage?: WorkoutStorageAdapter;
  recommendationStorage?: RecommendationStorageAdapter;
  memoryStorage?: TrainerMemoryStorageAdapter;
  now?: () => number;
}

export interface UnifiedLifecycleResult {
  ok: boolean;
  code?: string;
  message: string;
}

function collectSessionRecommendationRefs(
  recStorage: RecommendationStorageAdapter,
  sessionStartedAtMs: number | null,
): StoredRecommendationDecisionRef[] {
  const records = recStorage.loadRecords();
  if (records.length === 0) return [];
  const relevant =
    sessionStartedAtMs !== null
      ? records.filter((r) => {
          const ts = Date.parse(r.resolvedAtIso ?? r.generatedAtIso);
          return !Number.isNaN(ts) && ts >= sessionStartedAtMs - 60 * 60 * 1000;
        })
      : records.slice(0, 3);
  return relevant.slice(0, 5).map((r) => ({
    recommendationId: r.recommendationId,
    status: r.recommendationStatus,
    suggestedRepTarget: r.suggestedRepTarget,
  }));
}

/**
 * Shared authoritative persistence helper for ending or cancelling a workout
 * across both manual UI controls and voice ActionExecutor.
 */
export function finalizeAndPersistWorkoutSession(
  deps: {
    getState: () => ReturnType<typeof useAppStore.getState>;
    storage: WorkoutStorageAdapter;
    recommendationStorage: RecommendationStorageAdapter;
    nowMs: number;
  },
  isCancelled: boolean,
) {
  const before = deps.getState();
  const sessionId = before.workoutSessionId;
  const startedAtMs = before.squatSessionStartedAtMs;
  const exerciseId: SupportedExerciseId = isSupportedExerciseId(before.workout.exerciseId)
    ? before.workout.exerciseId
    : 'bodyweight_squat';
  const measurementType = before.workout.measurementType;
  const holdTargetSeconds = before.workout.holdTargetSeconds;
  const targetReps = before.workout.targetReps;
  const completedSets = before.workout.currentSet;
  const coachingEvents = before.coachingHistory;
  const engineSnapshot = before.engineSnapshot;
  const recommendationDecisions = collectSessionRecommendationRefs(
    deps.recommendationStorage,
    startedAtMs,
  );

  if (isCancelled) {
    before.cancelWorkoutSession(deps.nowMs, 'cancelled_by_user');
  } else {
    before.endSquatSession(deps.nowMs);
  }

  const completedState = deps.getState();
  const finalizedVerificationSnapshot = finalizePendingVerificationOnSessionEnd(
    completedState.verificationSnapshot,
    isCancelled,
    deps.nowMs,
  );
  if (finalizedVerificationSnapshot !== completedState.verificationSnapshot) {
    completedState.setVerificationSnapshot(finalizedVerificationSnapshot);
  }
  if (!sessionId || startedAtMs === null) {
    return {
      ok: true as const,
      persisted: false,
      alreadySaved: false,
      session: null,
      summary: null,
      message: isCancelled ? 'Prepared workout cancelled.' : 'Workout ended.',
    };
  }

  const activeDurationMs = computeActiveSessionDurationMs(completedState, deps.nowMs) ?? 0;

  const persisted = persistCompletedSquatSession(
    deps.storage,
    {
      sessionId,
      exerciseId,
      measurementType,
      holdTargetSeconds,
      squatSnapshot: completedState.squatSnapshot,
      engineSnapshot,
      activeDurationMs,
      notes: completedState.currentSessionNotes,
      lastSavedSessionId: completedState.lastSavedSessionId,
      nowMs: deps.nowMs,
      startedAtMs,
      targetReps,
      completedSets,
      isCancelled,
      coachingEvents,
      coachingVerifications: finalizedVerificationSnapshot.history,
      recommendationDecisions,
    },
    (savedId) => completedState.markSessionSaved(savedId),
  );

  if (!persisted.ok) {
    completedState.setLastCompletionOutcome({
      sessionId,
      status: isCancelled
        ? 'cancelled'
        : persisted.summary.validRepetitions > 0
          ? 'completed'
          : 'incomplete',
      validReps: persisted.summary.validRepetitions,
      targetReps,
      persisted: false,
    });
    return {
      ok: false as const,
      persisted: false,
      alreadySaved: false,
      code: persisted.code,
      message: persisted.message,
      summary: persisted.summary,
      session: persisted.session,
    };
  }

  completedState.setLastCompletionOutcome({
    sessionId,
    status: persisted.session.status,
    validReps: persisted.session.validReps,
    targetReps,
    persisted: true,
  });

  return {
    ok: true as const,
    persisted: true,
    alreadySaved: persisted.alreadySaved,
    session: persisted.session,
    summary: persisted.summary,
    message: isCancelled
      ? `Workout cancelled (${persisted.session.validReps} valid reps recorded).`
      : persisted.session.status === 'incomplete'
        ? 'Workout ended with 0 valid repetitions and recorded as incomplete.'
        : `Workout completed and saved with ${persisted.session.validReps} valid repetitions.`,
  };
}

export function runManualStartWorkout(deps: UnifiedLifecycleActionDeps = {}): UnifiedLifecycleResult {
  const getState = deps.getState ?? (() => useAppStore.getState());
  const nowMs = (deps.now ?? (() => Date.now()))();
  const state = getState();
  const check = validateStartWorkout(
    state.workout.status,
    state.cameraStatus === 'active',
    state.poseEngine.modelStatus === 'error',
  );
  if (!check.ok) {
    return { ok: false, code: check.code, message: check.message };
  }
  const sessionId = state.startWorkoutSession(nowMs);
  state.addDiagnostic({
    subsystem: 'tools',
    level: 'info',
    message: `Manual start_workout succeeded (${sessionId}).`,
  });
  return { ok: true, message: 'Squat workout started.' };
}

export function runManualPauseWorkout(
  reason = 'manual_pause',
  deps: UnifiedLifecycleActionDeps = {},
): UnifiedLifecycleResult {
  const getState = deps.getState ?? (() => useAppStore.getState());
  const nowMs = (deps.now ?? (() => Date.now()))();
  const state = getState();
  const check = validatePauseWorkout(state.workout.status, state.squatSessionStartedAtMs !== null);
  if (!check.ok) {
    return { ok: false, code: check.code, message: check.message };
  }
  state.pauseWorkoutSession(nowMs, reason);
  state.addDiagnostic({
    subsystem: 'tools',
    level: 'info',
    message: 'Manual pause_workout succeeded.',
  });
  return { ok: true, message: 'Workout paused.' };
}

export function runManualResumeWorkout(deps: UnifiedLifecycleActionDeps = {}): UnifiedLifecycleResult {
  const getState = deps.getState ?? (() => useAppStore.getState());
  const nowMs = (deps.now ?? (() => Date.now()))();
  const state = getState();
  const check = validateResumeWorkout(state.workout.status, state.squatSessionStartedAtMs !== null);
  if (!check.ok) {
    return { ok: false, code: check.code, message: check.message };
  }
  state.resumeWorkoutSession(nowMs);
  state.addDiagnostic({
    subsystem: 'tools',
    level: 'info',
    message: 'Manual resume_workout succeeded.',
  });
  return { ok: true, message: 'Workout resumed.' };
}

export function runManualStartRest(
  seconds?: number,
  deps: UnifiedLifecycleActionDeps = {},
): UnifiedLifecycleResult {
  const getState = deps.getState ?? (() => useAppStore.getState());
  const nowMs = (deps.now ?? (() => Date.now()))();
  const state = getState();
  const memoryRecords = deps.memoryStorage
    ? deps.memoryStorage.loadRecords()
    : state.trainerMemoryRecords;
  const resolved = resolveEffectiveRestSeconds({
    explicitSeconds: seconds,
    records: memoryRecords,
    defaultSeconds: DEFAULT_REST_SECONDS,
  });
  const check = validateStartRest(
    state.workout.status,
    state.squatSessionStartedAtMs !== null,
    resolved.seconds,
  );
  if (!check.ok) {
    return { ok: false, code: check.code, message: check.message };
  }
  state.startRestSession(nowMs, resolved.seconds, 'manual_rest');
  state.addDiagnostic({
    subsystem: 'tools',
    level: 'info',
    message: `Manual start_rest_timer started (${resolved.seconds}s via ${resolved.source}).`,
  });
  return { ok: true, message: `Rest timer started for ${resolved.seconds}s.` };
}

export function runManualExtendRest(
  additionalSeconds = 30,
  deps: UnifiedLifecycleActionDeps = {},
): UnifiedLifecycleResult {
  const getState = deps.getState ?? (() => useAppStore.getState());
  const nowMs = (deps.now ?? (() => Date.now()))();
  const state = getState();
  const check = validateExtendRest(state.workout.status, additionalSeconds);
  if (!check.ok) {
    return { ok: false, code: check.code, message: check.message };
  }
  state.extendRestSession(nowMs, additionalSeconds);
  return {
    ok: true,
    message: `Rest extended by ${additionalSeconds}s (${getState().workout.restRemainingSeconds}s remaining).`,
  };
}

export function runManualSkipRest(deps: UnifiedLifecycleActionDeps = {}): UnifiedLifecycleResult {
  const getState = deps.getState ?? (() => useAppStore.getState());
  const nowMs = (deps.now ?? (() => Date.now()))();
  const state = getState();
  const check = validateSkipRest(state.workout.status);
  if (!check.ok) {
    return { ok: false, code: check.code, message: check.message };
  }
  state.skipRestSession(nowMs);
  state.addDiagnostic({
    subsystem: 'tools',
    level: 'info',
    message: 'Manual skip_rest_timer resumed workout.',
  });
  return { ok: true, message: 'Rest skipped; workout resumed.' };
}

export function runManualEndWorkout(deps: UnifiedLifecycleActionDeps = {}): UnifiedLifecycleResult {
  const getState = deps.getState ?? (() => useAppStore.getState());
  const storage = deps.storage ?? defaultWorkoutStorage;
  const recommendationStorage = deps.recommendationStorage ?? defaultRecommendationStorage;
  const nowMs = (deps.now ?? (() => Date.now()))();
  const state = getState();
  const check = validateEndWorkout(state.workout.status, state.squatSessionStartedAtMs !== null);
  if (!check.ok) {
    return { ok: false, code: check.code, message: check.message };
  }
  const result = finalizeAndPersistWorkoutSession(
    { getState, storage, recommendationStorage, nowMs },
    false,
  );
  if (!result.ok) {
    state.addDiagnostic({ subsystem: 'storage', level: 'error', message: result.message });
    return { ok: false, code: result.code, message: result.message };
  }
  if (!result.alreadySaved && result.session) {
    state.addDiagnostic({
      subsystem: 'storage',
      level: 'info',
      message: `Saved ${result.session.status} session ${result.session.id} (${result.session.validReps} valid reps).`,
    });
  }
  return { ok: true, message: result.message };
}

export function runManualCancelWorkout(
  reason = 'cancelled_by_user',
  deps: UnifiedLifecycleActionDeps = {},
): UnifiedLifecycleResult {
  const getState = deps.getState ?? (() => useAppStore.getState());
  const storage = deps.storage ?? defaultWorkoutStorage;
  const recommendationStorage = deps.recommendationStorage ?? defaultRecommendationStorage;
  const nowMs = (deps.now ?? (() => Date.now()))();
  const state = getState();
  const check = validateCancelWorkout(state.workout.status);
  if (!check.ok) {
    return { ok: false, code: check.code, message: check.message };
  }
  const result = finalizeAndPersistWorkoutSession(
    { getState, storage, recommendationStorage, nowMs },
    true,
  );
  if (!result.ok) {
    state.addDiagnostic({ subsystem: 'storage', level: 'error', message: result.message });
    return { ok: false, code: result.code, message: result.message };
  }
  state.addDiagnostic({
    subsystem: 'tools',
    level: 'info',
    message: `Workout cancelled (${reason}).`,
  });
  return { ok: true, message: result.message };
}

export function runManualSavePreference(
  category: TrainerMemoryCategory,
  value: unknown,
  deps: UnifiedLifecycleActionDeps = {},
): MemoryActionResult {
  const getState = deps.getState ?? (() => useAppStore.getState());
  const memoryStorage = deps.memoryStorage ?? defaultTrainerMemoryStorage;
  const nowIso = new Date((deps.now ?? (() => Date.now()))()).toISOString();
  const result = saveConfirmedPreferenceToStorage(memoryStorage, {
    category,
    value,
    source: 'explicit_user',
    nowIso,
  });
  const state = getState();
  if (result.ok) {
    state.setTrainerMemoryRecords(result.records);
    state.addDiagnostic({
      subsystem: 'storage',
      level: 'info',
      message: `Saved trainer preference ${category} = ${result.record ? formatPreferenceValue(category, result.record.value) : String(value)}.`,
    });
  } else {
    state.addDiagnostic({ subsystem: 'storage', level: 'warn', message: result.error });
  }
  return result;
}

export function runManualDeletePreference(
  category: TrainerMemoryCategory,
  deps: UnifiedLifecycleActionDeps = {},
): MemoryActionResult {
  const getState = deps.getState ?? (() => useAppStore.getState());
  const memoryStorage = deps.memoryStorage ?? defaultTrainerMemoryStorage;
  const result = deleteTrainerPreferenceFromStorage(memoryStorage, { category });
  const state = getState();
  if (result.ok) {
    state.setTrainerMemoryRecords(result.records);
    state.addDiagnostic({
      subsystem: 'storage',
      level: 'info',
      message: `Deleted trainer preference (${category}).`,
    });
  } else {
    state.addDiagnostic({ subsystem: 'storage', level: 'warn', message: result.error });
  }
  return result;
}

export function runManualClearPreferences(
  deps: UnifiedLifecycleActionDeps = {},
): MemoryActionResult {
  const getState = deps.getState ?? (() => useAppStore.getState());
  const memoryStorage = deps.memoryStorage ?? defaultTrainerMemoryStorage;
  const result = deleteTrainerPreferenceFromStorage(memoryStorage, { clearAll: true });
  const state = getState();
  if (result.ok) {
    state.setTrainerMemoryRecords(result.records);
    state.addDiagnostic({
      subsystem: 'storage',
      level: 'info',
      message: 'Cleared all trainer preferences.',
    });
  } else {
    state.addDiagnostic({ subsystem: 'storage', level: 'warn', message: result.error });
  }
  return result;
}

export function runManualResolvePendingPreference(
  suggestionId: string,
  decision: 'confirmed' | 'dismissed',
  deps: UnifiedLifecycleActionDeps = {},
): MemoryActionResult {
  const getState = deps.getState ?? (() => useAppStore.getState());
  const memoryStorage = deps.memoryStorage ?? defaultTrainerMemoryStorage;
  const nowIso = new Date((deps.now ?? (() => Date.now()))()).toISOString();
  const result = resolvePendingSuggestionInStorage(memoryStorage, suggestionId, decision, nowIso);
  const state = getState();
  if (result.ok) {
    state.setTrainerMemoryRecords(result.records);
    state.addDiagnostic({
      subsystem: 'storage',
      level: 'info',
      message: `Pending trainer suggestion ${suggestionId} marked ${decision}.`,
    });
  }
  return result;
}

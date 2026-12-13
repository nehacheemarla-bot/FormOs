import type {
  RecommendationAnalytics,
  StoredRecommendationRecord,
} from '../../../server/recommendationTypes';
import {
  InMemoryRecommendationStorageAdapter,
  defaultRecommendationStorage,
  transitionRecommendationLifecycle,
  type RecommendationStorageAdapter,
} from '../../services/recommendationStorage';
import type { WorkoutStorageAdapter } from '../../services/workoutStorage';
import {
  formatPreferenceValue,
  getConfirmedPreference,
  getConfirmedPreferences,
  getPendingSuggestions,
  resolveEffectiveRestSeconds,
  retrieveRelevantTrainerContext,
  validateCategoryPreferenceValue,
} from '../../engines/trainerMemoryEngine';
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
import {
  defaultTrainerMemoryStorage,
  deleteTrainerPreferenceFromStorage,
  InMemoryTrainerMemoryStorageAdapter,
  saveConfirmedPreferenceToStorage,
  type TrainerMemoryStorageAdapter,
} from '../../services/trainerMemoryStorage';
import {
  computePersonalRecord,
  defaultWorkoutStorage,
  type StoredWorkoutSession,
} from '../../services/workoutStorage';
import type { useAppStore } from '../../stores/appStore';
import { fetchRecommendationAnalytics } from '../profile/trainingProfileClient';
import { ConfirmationGate } from './confirmationGate';
import {
  EXERCISE_CATALOGUE,
  getExerciseDefinition,
  isSupportedExerciseId,
} from '../../exercises/exerciseRegistry';
import {
  validateToolCallArguments,
  type RegisteredToolName,
  type ToolArgsMap,
  type ToolErrorCode,
  type ToolExecutionResult,
} from './toolSchemas';
import { extractWorkoutContext } from './workoutContext';
import { finalizeAndPersistWorkoutSession } from './workoutLifecycleActions';

export interface ActionExecutorDependencies {
  getState: () => ReturnType<typeof useAppStore.getState>;
  storage: WorkoutStorageAdapter;
  recommendationStorage?: RecommendationStorageAdapter;
  memoryStorage?: TrainerMemoryStorageAdapter;
  fetchAnalytics?: () => Promise<RecommendationAnalytics>;
  confirmationGate: ConfirmationGate;
  now?: () => number;
}

export interface ExecutionContextMeta {
  expectedSessionId?: string | null;
}

/**
 * Validated, narrowly scoped action execution layer for FORMOS tools.
 * Enforces Zod schemas, workout FSM transitions, application confirmations, and storage safety.
 */
export class ActionExecutor {
  private readonly getState: () => ReturnType<typeof useAppStore.getState>;
  private readonly storage: WorkoutStorageAdapter;
  private readonly recommendationStorage: RecommendationStorageAdapter;
  private readonly memoryStorage: TrainerMemoryStorageAdapter;
  private readonly fetchAnalytics: () => Promise<RecommendationAnalytics>;
  private readonly confirmationGate: ConfirmationGate;
  private readonly now: () => number;

  constructor(deps: ActionExecutorDependencies) {
    this.getState = deps.getState;
    this.storage = deps.storage;
    this.recommendationStorage =
      deps.recommendationStorage ?? new InMemoryRecommendationStorageAdapter();
    this.memoryStorage =
      deps.memoryStorage ?? new InMemoryTrainerMemoryStorageAdapter();
    this.fetchAnalytics =
      deps.fetchAnalytics ??
      (() =>
        fetchRecommendationAnalytics({
          recommendationStorage: this.recommendationStorage,
          workoutStorage: this.storage,
        }));
    this.confirmationGate = deps.confirmationGate;
    this.now = deps.now ?? (() => Date.now());
  }

  getConfirmationGate(): ConfirmationGate {
    return this.confirmationGate;
  }

  async executeAsync(
    toolName: string,
    rawArgs: unknown,
    meta: ExecutionContextMeta = {},
  ): Promise<ToolExecutionResult> {
    const validated = validateToolCallArguments(toolName, rawArgs);
    if (!validated.ok) {
      return validated.error;
    }
    if (validated.tool === 'get_recommendation_analytics') {
      return this.handleGetRecommendationAnalytics();
    }
    return this.execute(toolName, rawArgs, meta);
  }

  execute(
    toolName: string,
    rawArgs: unknown,
    meta: ExecutionContextMeta = {},
  ): ToolExecutionResult {
    const validated = validateToolCallArguments(toolName, rawArgs);
    if (!validated.ok) {
      return validated.error;
    }

    const nowMs = this.now();
    const state = this.getState();

    // Prevent stale tool requests from mutating a newer workout session.
    if (
      meta.expectedSessionId !== undefined &&
      meta.expectedSessionId !== state.workoutSessionId &&
      (validated.tool === 'pause_workout' ||
        validated.tool === 'resume_workout' ||
        validated.tool === 'end_workout' ||
        validated.tool === 'cancel_workout' ||
        validated.tool === 'start_rest_timer' ||
        validated.tool === 'extend_rest_timer' ||
        validated.tool === 'skip_rest_timer')
    ) {
      return {
        success: false,
        tool: validated.tool,
        code: 'SESSION_MISMATCH',
        message: 'That action targeted an older workout session that is no longer active.',
      };
    }

    switch (validated.tool) {
      case 'start_workout':
        return this.handleStartWorkout(
          validated.args as ToolArgsMap['start_workout'],
          nowMs,
        );
      case 'pause_workout':
        return this.handlePauseWorkout(
          validated.args as ToolArgsMap['pause_workout'],
          nowMs,
        );
      case 'resume_workout':
        return this.handleResumeWorkout(
          validated.args as ToolArgsMap['resume_workout'],
          nowMs,
        );
      case 'end_workout':
        return this.handleEndWorkout(
          validated.args as ToolArgsMap['end_workout'],
          nowMs,
        );
      case 'cancel_workout':
        return this.handleCancelWorkout(
          validated.args as ToolArgsMap['cancel_workout'],
          nowMs,
        );
      case 'start_rest_timer':
        return this.handleStartRestTimer(
          validated.args as ToolArgsMap['start_rest_timer'],
          nowMs,
        );
      case 'extend_rest_timer':
        return this.handleExtendRestTimer(
          validated.args as ToolArgsMap['extend_rest_timer'],
          nowMs,
        );
      case 'skip_rest_timer':
        return this.handleSkipRestTimer(nowMs);
      case 'get_workout_status':
        return this.handleGetWorkoutStatus(nowMs);
      case 'get_coaching_verification':
        return this.handleGetCoachingVerification();
      case 'get_personal_records':
        return this.handleGetPersonalRecords(
          validated.args as ToolArgsMap['get_personal_records'],
        );
      case 'get_workout_history':
        return this.handleGetWorkoutHistory(
          validated.args as ToolArgsMap['get_workout_history'],
        );
      case 'save_workout_note':
        return this.handleSaveWorkoutNote(
          validated.args as ToolArgsMap['save_workout_note'],
        );
      case 'get_latest_workout_recommendation':
        return this.handleGetLatestRecommendation();
      case 'explain_workout_recommendation':
        return this.handleExplainRecommendation(
          validated.args as ToolArgsMap['explain_workout_recommendation'],
        );
      case 'get_recommendation_analytics':
        return {
          success: false,
          tool: 'get_recommendation_analytics',
          code: 'ANALYTICS_UNAVAILABLE',
          message:
            'Recommendation analytics must be retrieved asynchronously from the analytics API.',
        };
      case 'approve_workout_recommendation':
        return this.handleResolveRecommendation(
          'approve_workout_recommendation',
          'approved',
          validated.args as ToolArgsMap['approve_workout_recommendation'],
          nowMs,
        );
      case 'dismiss_workout_recommendation':
        return this.handleResolveRecommendation(
          'dismiss_workout_recommendation',
          'dismissed',
          validated.args as ToolArgsMap['dismiss_workout_recommendation'],
          nowMs,
        );
      case 'get_trainer_memory':
        return this.handleGetTrainerMemory(
          validated.args as ToolArgsMap['get_trainer_memory'],
        );
      case 'save_trainer_preference':
        return this.handleSaveTrainerPreference(
          validated.args as ToolArgsMap['save_trainer_preference'],
          nowMs,
        );
      case 'delete_trainer_preference':
        return this.handleDeleteTrainerPreference(
          validated.args as ToolArgsMap['delete_trainer_preference'],
          nowMs,
        );
      case 'list_available_exercises':
        return this.handleListAvailableExercises();
      case 'select_exercise':
        return this.handleSelectExercise(
          validated.args as ToolArgsMap['select_exercise'],
          nowMs,
        );
      case 'get_exercise_instructions':
        return this.handleGetExerciseInstructions(
          validated.args as ToolArgsMap['get_exercise_instructions'],
        );
      case 'update_hold_target':
        return this.handleUpdateHoldTarget(
          validated.args as ToolArgsMap['update_hold_target'],
        );
    }
  }

  private syncConfirmationToStore(nowMs: number): void {
    const state = this.getState();
    const pending = this.confirmationGate.getPending(nowMs);
    if (!pending) {
      state.setPendingConfirmation(null);
      return;
    }
    state.setPendingConfirmation({
      id: pending.id,
      toolName: pending.toolName,
      summary: pending.summary,
      expiresAtMs: pending.expiresAtMs,
    });
  }

  private handleStartWorkout(
    args: ToolArgsMap['start_workout'],
    nowMs: number,
  ): ToolExecutionResult {
    const state = this.getState();
    const check = validateStartWorkout(
      state.workout.status,
      state.cameraStatus === 'active',
      state.poseEngine.modelStatus === 'error',
    );
    if (!check.ok) {
      return {
        success: false,
        tool: 'start_workout',
        code: check.code as ToolErrorCode,
        message: check.message,
      };
    }

    const auth = this.confirmationGate.authorizeExecution('start_workout', args, nowMs);
    this.syncConfirmationToStore(nowMs);
    if (!auth.ok) {
      return {
        success: false,
        tool: 'start_workout',
        code: auth.code,
        message: auth.message,
        details: auth.pending ? { confirmation_id: auth.pending.id } : undefined,
      };
    }

    const targetExercise =
      args.workout_type === 'squat' || !args.workout_type
        ? 'bodyweight_squat'
        : args.workout_type;
    state.selectExercise(targetExercise);
    const sessionId = state.startWorkoutSession(nowMs);
    const updatedState = this.getState();
    const def = isSupportedExerciseId(targetExercise) ? getExerciseDefinition(targetExercise) : null;
    return {
      success: true,
      tool: 'start_workout',
      message: `Your ${def?.displayName ?? 'squat'} workout has started.`,
      data: {
        session_id: sessionId,
        workout_type: args.workout_type,
        exercise_id: targetExercise,
        measurement_type: updatedState.workout.measurementType ?? 'repetitions',
        status: 'active',
        target_reps: updatedState.workout.targetReps,
        hold_target_seconds: updatedState.workout.holdTargetSeconds ?? 30,
      },
    };
  }

  private handlePauseWorkout(
    args: ToolArgsMap['pause_workout'],
    nowMs: number,
  ): ToolExecutionResult {
    const state = this.getState();
    const check = validatePauseWorkout(
      state.workout.status,
      state.squatSessionStartedAtMs !== null,
    );
    if (!check.ok) {
      return {
        success: false,
        tool: 'pause_workout',
        code: check.code as ToolErrorCode,
        message: check.message,
      };
    }

    const ok = state.pauseWorkoutSession(nowMs, args.reason);
    if (!ok) {
      return {
        success: false,
        tool: 'pause_workout',
        code: 'TOOL_EXECUTION_FAILED',
        message: 'Unable to pause the workout.',
      };
    }

    const updated = this.getState();
    return {
      success: true,
      tool: 'pause_workout',
      message: 'Workout paused. Your repetition count has been preserved.',
      data: {
        session_id: updated.workoutSessionId,
        status: 'paused',
        valid_reps: updated.squatSnapshot.validReps,
        reason: updated.pauseReason,
      },
    };
  }

  private handleResumeWorkout(
    args: ToolArgsMap['resume_workout'],
    nowMs: number,
  ): ToolExecutionResult {
    const state = this.getState();
    const check = validateResumeWorkout(
      state.workout.status,
      state.squatSessionStartedAtMs !== null,
    );
    if (!check.ok) {
      return {
        success: false,
        tool: 'resume_workout',
        code: check.code as ToolErrorCode,
        message: check.message,
      };
    }

    const auth = this.confirmationGate.authorizeExecution('resume_workout', args, nowMs);
    this.syncConfirmationToStore(nowMs);
    if (!auth.ok) {
      return {
        success: false,
        tool: 'resume_workout',
        code: auth.code,
        message: auth.message,
        details: auth.pending ? { confirmation_id: auth.pending.id } : undefined,
      };
    }

    const ok = state.resumeWorkoutSession(nowMs);
    if (!ok) {
      return {
        success: false,
        tool: 'resume_workout',
        code: 'TOOL_EXECUTION_FAILED',
        message: 'Unable to resume the workout.',
      };
    }

    const updated = this.getState();
    return {
      success: true,
      tool: 'resume_workout',
      message: 'Workout resumed.',
      data: {
        session_id: updated.workoutSessionId,
        status: 'active',
        current_set: updated.workout.currentSet,
        valid_reps: updated.squatSnapshot.validReps,
      },
    };
  }

  private handleEndWorkout(
    args: ToolArgsMap['end_workout'],
    nowMs: number,
  ): ToolExecutionResult {
    const state = this.getState();
    const check = validateEndWorkout(
      state.workout.status,
      state.squatSessionStartedAtMs !== null,
    );
    if (!check.ok) {
      return {
        success: false,
        tool: 'end_workout',
        code: check.code as ToolErrorCode,
        message: check.message,
      };
    }

    const auth = this.confirmationGate.authorizeExecution('end_workout', args, nowMs);
    this.syncConfirmationToStore(nowMs);
    if (!auth.ok) {
      return {
        success: false,
        tool: 'end_workout',
        code: auth.code,
        message: auth.message,
        details: auth.pending ? { confirmation_id: auth.pending.id } : undefined,
      };
    }

    const result = finalizeAndPersistWorkoutSession(
      {
        getState: this.getState,
        storage: this.storage,
        recommendationStorage: this.recommendationStorage,
        nowMs,
      },
      false,
    );

    if (!result.ok) {
      return {
        success: false,
        tool: 'end_workout',
        code: 'PERSISTENCE_FAILED',
        message: result.message,
        details: {
          session_id: state.workoutSessionId,
          persisted: false,
          summary: result.summary,
        },
      };
    }

    return {
      success: true,
      tool: 'end_workout',
      message: result.message,
      data: {
        session_id: result.session?.id ?? state.workoutSessionId,
        status: result.session?.status ?? 'completed',
        workout_status: 'completed',
        persisted: result.persisted,
        session: result.session,
        summary: result.summary,
      },
    };
  }

  private handleCancelWorkout(
    args: ToolArgsMap['cancel_workout'],
    nowMs: number,
  ): ToolExecutionResult {
    const state = this.getState();
    const check = validateCancelWorkout(state.workout.status);
    if (!check.ok) {
      return {
        success: false,
        tool: 'cancel_workout',
        code: check.code as ToolErrorCode,
        message: check.message,
      };
    }

    const auth = this.confirmationGate.authorizeExecution('cancel_workout', args, nowMs);
    this.syncConfirmationToStore(nowMs);
    if (!auth.ok) {
      return {
        success: false,
        tool: 'cancel_workout',
        code: auth.code,
        message: auth.message,
        details: auth.pending ? { confirmation_id: auth.pending.id } : undefined,
      };
    }

    const result = finalizeAndPersistWorkoutSession(
      {
        getState: this.getState,
        storage: this.storage,
        recommendationStorage: this.recommendationStorage,
        nowMs,
      },
      true,
    );

    if (!result.ok) {
      return {
        success: false,
        tool: 'cancel_workout',
        code: 'PERSISTENCE_FAILED',
        message: result.message,
      };
    }

    return {
      success: true,
      tool: 'cancel_workout',
      message: result.message,
      data: {
        session_id: result.session?.id ?? state.workoutSessionId,
        status: 'cancelled',
        persisted: result.persisted,
        reason: args.reason ?? null,
      },
    };
  }

  private handleStartRestTimer(
    args: ToolArgsMap['start_rest_timer'],
    nowMs: number,
  ): ToolExecutionResult {
    const state = this.getState();
    const resolved = resolveEffectiveRestSeconds({
      explicitSeconds: args.seconds,
      records: this.memoryStorage.loadRecords(),
      defaultSeconds: DEFAULT_REST_SECONDS,
    });
    const check = validateStartRest(
      state.workout.status,
      state.squatSessionStartedAtMs !== null,
      resolved.seconds,
    );
    if (!check.ok) {
      return {
        success: false,
        tool: 'start_rest_timer',
        code: check.code as ToolErrorCode,
        message: check.message,
      };
    }

    const ok = state.startRestSession(nowMs, resolved.seconds, args.reason);
    if (!ok) {
      return {
        success: false,
        tool: 'start_rest_timer',
        code: 'TOOL_EXECUTION_FAILED',
        message: 'Unable to start rest timer.',
      };
    }

    return {
      success: true,
      tool: 'start_rest_timer',
      message:
        resolved.source === 'confirmed_preference'
          ? `Rest timer started for ${resolved.seconds} seconds (using your saved rest preference).`
          : `Rest timer started for ${resolved.seconds} seconds.`,
      data: {
        session_id: this.getState().workoutSessionId,
        status: 'resting',
        rest_remaining_seconds: this.getState().workout.restRemainingSeconds,
        duration_source: resolved.source,
        reason: args.reason ?? null,
      },
    };
  }

  private handleExtendRestTimer(
    args: ToolArgsMap['extend_rest_timer'],
    nowMs: number,
  ): ToolExecutionResult {
    const state = this.getState();
    const check = validateExtendRest(state.workout.status, args.additional_seconds);
    if (!check.ok) {
      return {
        success: false,
        tool: 'extend_rest_timer',
        code: check.code as ToolErrorCode,
        message: check.message,
      };
    }

    const ok = state.extendRestSession(nowMs, args.additional_seconds);
    if (!ok) {
      return {
        success: false,
        tool: 'extend_rest_timer',
        code: 'TOOL_EXECUTION_FAILED',
        message: 'Unable to extend rest timer.',
      };
    }

    const remaining = this.getState().workout.restRemainingSeconds;
    return {
      success: true,
      tool: 'extend_rest_timer',
      message: `Rest timer extended by ${args.additional_seconds} seconds (${remaining}s remaining).`,
      data: {
        session_id: this.getState().workoutSessionId,
        status: 'resting',
        rest_remaining_seconds: remaining,
      },
    };
  }

  private handleSkipRestTimer(nowMs: number): ToolExecutionResult {
    const state = this.getState();
    const check = validateSkipRest(state.workout.status);
    if (!check.ok) {
      return {
        success: false,
        tool: 'skip_rest_timer',
        code: check.code as ToolErrorCode,
        message: check.message,
      };
    }

    const ok = state.skipRestSession(nowMs);
    if (!ok) {
      return {
        success: false,
        tool: 'skip_rest_timer',
        code: 'TOOL_EXECUTION_FAILED',
        message: 'Unable to skip rest timer.',
      };
    }

    const updated = this.getState();
    return {
      success: true,
      tool: 'skip_rest_timer',
      message: `Rest ended. Resuming workout for set ${updated.workout.currentSet}.`,
      data: {
        session_id: updated.workoutSessionId,
        status: 'active',
        current_set: updated.workout.currentSet,
        rest_remaining_seconds: 0,
      },
    };
  }

  private handleGetWorkoutStatus(nowMs: number): ToolExecutionResult {
    const state = this.getState();
    const ctx = extractWorkoutContext(state, nowMs);
    const isSquat = (ctx.exerciseId ?? state.workout.exerciseId) === 'bodyweight_squat';
    const isTimedHold = ctx.measurementType === 'timed_hold';
    const holdSec = Number(((ctx.holdDurationMs ?? 0) / 1000).toFixed(1));
    const holdTargetSec = ctx.holdTargetSeconds ?? state.workout.holdTargetSeconds ?? 30;
    const progressSummary = isTimedHold
      ? `${holdSec}s/${holdTargetSec}s hold`
      : `${ctx.validReps}/${ctx.targetReps} valid reps`;

    return {
      success: true,
      tool: 'get_workout_status',
      message: `${ctx.exerciseName} status is ${ctx.sessionStatus} (${progressSummary}).`,
      data: {
        workout_status: state.workout.status,
        session_status: ctx.sessionStatus,
        exercise_id: ctx.exerciseId ?? state.workout.exerciseId,
        workout_type: isSquat ? 'squat' : state.workout.exerciseId,
        exercise_name: ctx.exerciseName,
        measurement_type: ctx.measurementType ?? 'repetitions',
        session_id: ctx.sessionId,
        target_reps: ctx.targetReps,
        hold_target_seconds: holdTargetSec,
        current_set: ctx.currentSet,
        rest_remaining_seconds: ctx.restRemainingSeconds,
        valid_reps: ctx.validReps,
        incomplete_reps: ctx.incompleteReps,
        hold_duration_ms: ctx.holdDurationMs ?? 0,
        hold_duration_sec: holdSec,
        duration_sec: ctx.sessionDurationSec,
        tracking_status: ctx.trackingStatus,
        tracking_confidence: ctx.trackingConfidence,
        squat_state: ctx.squatState,
        movement_state: isSquat ? ctx.squatState : (state.engineSnapshot?.movementState ?? 'idle'),
        current_form_feedback: ctx.latestFormFeedback,
        latest_coaching_feedback: ctx.latestCoachingFeedback ?? null,
        coaching_verification: ctx.latestVerification,
        exercise_measurements: ctx.exerciseMeasurements ?? {},
        latest_metrics: isSquat
          ? {
              left_knee_angle_deg:
                state.squatSnapshot.leftKneeAngleDeg !== null
                  ? Number(state.squatSnapshot.leftKneeAngleDeg.toFixed(1))
                  : null,
              right_knee_angle_deg:
                state.squatSnapshot.rightKneeAngleDeg !== null
                  ? Number(state.squatSnapshot.rightKneeAngleDeg.toFixed(1))
                  : null,
              torso_inclination_deg:
                state.squatSnapshot.torsoInclinationDeg !== null
                  ? Number(state.squatSnapshot.torsoInclinationDeg.toFixed(1))
                  : null,
              current_depth: ctx.currentDepth,
              latest_tempo: ctx.latestTempo,
            }
          : { ...(ctx.exerciseMeasurements ?? {}) },
      },
    };
  }

  private handleGetCoachingVerification(): ToolExecutionResult {
    const state = this.getState();
    const liveSnap = state.verificationSnapshot;
    const liveResult = liveSnap?.latestResult ?? null;

    const storedSessions = this.storage.loadSessions();
    const persistedVerifications = storedSessions.flatMap((s) => s.coachingVerifications ?? []);
    const latestResult = liveResult ?? persistedVerifications[0] ?? null;

    if (!latestResult && (!liveSnap || (liveSnap.state === 'idle' && liveSnap.baselineSamples.length === 0))) {
      return {
        success: true,
        tool: 'get_coaching_verification',
        message: 'No coaching verification measurements have been recorded yet.',
        data: {
          has_verification: false,
          verification_state: liveSnap?.state ?? 'idle',
          result: null,
        },
      };
    }

    if (!latestResult) {
      return {
        success: true,
        tool: 'get_coaching_verification',
        message: liveSnap.activeCoachingEvent
          ? `Verification is currently collecting post-coaching repetitions (${liveSnap.postSamples.length}/3) after "${liveSnap.activeCoachingEvent.instruction}".`
          : `Collecting baseline repetitions (${liveSnap.baselineSamples.length}/3) before any tempo coaching instruction.`,
        data: {
          has_verification: false,
          verification_state: liveSnap.state,
          baseline_count: liveSnap.baselineSamples.length,
          post_count: liveSnap.postSamples.length,
          coaching_instruction: liveSnap.activeCoachingEvent?.instruction ?? null,
          result: null,
        },
      };
    }

    return {
      success: true,
      tool: 'get_coaching_verification',
      message: latestResult.explanation,
      data: {
        has_verification: true,
        verification_state: liveSnap?.state ?? 'verified',
        verification_id: latestResult.verificationId,
        coaching_instruction: latestResult.coachingInstruction,
        coaching_category: latestResult.coachingCategory,
        metric: latestResult.metric,
        outcome: latestResult.outcome,
        data_sufficiency: latestResult.dataSufficiency,
        baseline_count: latestResult.baselineMeasurementsMs.length,
        post_count: latestResult.postCoachingMeasurementsMs.length,
        baseline_mean_sec: latestResult.baselineStats
          ? Number((latestResult.baselineStats.meanMs / 1000).toFixed(2))
          : null,
        post_mean_sec: latestResult.postCoachingStats
          ? Number((latestResult.postCoachingStats.meanMs / 1000).toFixed(2))
          : null,
        baseline_std_dev_sec: latestResult.baselineStats
          ? Number((latestResult.baselineStats.populationStdDevMs / 1000).toFixed(2))
          : null,
        post_std_dev_sec: latestResult.postCoachingStats
          ? Number((latestResult.postCoachingStats.populationStdDevMs / 1000).toFixed(2))
          : null,
        absolute_change_ms:
          latestResult.absoluteStdDevChangeMs !== null
            ? Number(latestResult.absoluteStdDevChangeMs.toFixed(1))
            : null,
        percentage_reduction:
          latestResult.percentageStdDevReduction !== null
            ? Number(latestResult.percentageStdDevReduction.toFixed(1))
            : null,
        limitations: latestResult.limitations,
        interruption_reason: latestResult.interruptionReason,
      },
    };
  }

  private handleGetPersonalRecords(
    args: ToolArgsMap['get_personal_records'],
  ): ToolExecutionResult {
    const state = this.getState();
    const exerciseId =
      args.exercise_id ??
      (isSupportedExerciseId(state.workout.exerciseId)
        ? state.workout.exerciseId
        : 'bodyweight_squat');
    const sessions = this.storage.loadSessions();
    const record = computePersonalRecord(sessions, args.metric, exerciseId);

    return {
      success: true,
      tool: 'get_personal_records',
      message: record.details,
      data: { exercise_id: exerciseId, ...record },
    };
  }

  private handleGetWorkoutHistory(
    args: ToolArgsMap['get_workout_history'],
  ): ToolExecutionResult {
    const sessions = this.storage.loadSessions().slice(0, args.limit);
    return {
      success: true,
      tool: 'get_workout_history',
      message:
        sessions.length === 0
          ? 'No completed workout sessions have been saved yet.'
          : `Retrieved ${sessions.length} saved workout session(s).`,
      data: {
        count: sessions.length,
        sessions,
      },
    };
  }

  private handleSaveWorkoutNote(
    args: ToolArgsMap['save_workout_note'],
  ): ToolExecutionResult {
    const state = this.getState();
    const targetId = args.session_id ?? state.workoutSessionId;

    if (!targetId) {
      return {
        success: false,
        tool: 'save_workout_note',
        code: 'WORKOUT_NOT_FOUND',
        message: 'No active or specified workout session found to attach this note to.',
      };
    }

    const storedSessions = this.storage.loadSessions();
    const isSavedInStorage = storedSessions.some((s) => s.id === targetId);
    const isCurrentInMemory = state.workoutSessionId === targetId;

    if (!isSavedInStorage && !isCurrentInMemory) {
      return {
        success: false,
        tool: 'save_workout_note',
        code: args.session_id ? 'SESSION_MISMATCH' : 'WORKOUT_NOT_FOUND',
        message: `Workout session "${targetId}" could not be found.`,
      };
    }

    let updatedStoredSession: StoredWorkoutSession | null = null;
    if (isSavedInStorage) {
      try {
        updatedStoredSession = this.storage.appendSessionNote(targetId, args.note);
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'Storage write error';
        return {
          success: false,
          tool: 'save_workout_note',
          code: 'PERSISTENCE_FAILED',
          message: `Failed to save note to storage: ${reason}`,
        };
      }
    }

    if (isCurrentInMemory) {
      state.attachCurrentSessionNote(args.note);
    }

    const notes = updatedStoredSession
      ? updatedStoredSession.notes
      : this.getState().currentSessionNotes;

    return {
      success: true,
      tool: 'save_workout_note',
      message: 'Workout note saved.',
      data: {
        session_id: targetId,
        note: args.note,
        total_notes: notes.length,
        persisted: isSavedInStorage,
      },
    };
  }

  private selectTargetRecommendation(
    recommendationId?: string,
  ): { target: StoredRecommendationRecord | null; hasAnyRecords: boolean } {
    const records = this.recommendationStorage.loadRecords();
    if (records.length === 0) {
      return { target: null, hasAnyRecords: false };
    }
    if (recommendationId) {
      return {
        target: records.find((r) => r.recommendationId === recommendationId) ?? null,
        hasAnyRecords: true,
      };
    }
    const latestPending = records.find((r) => r.recommendationStatus === 'pending_approval');
    return {
      target: latestPending ?? records[0] ?? null,
      hasAnyRecords: true,
    };
  }

  private formatSafeRecommendationSummary(rec: StoredRecommendationRecord) {
    return {
      recommendation_id: rec.recommendationId,
      status: rec.recommendationStatus,
      category: rec.recommendationCategory,
      suggested_rep_target: rec.suggestedRepTarget,
      previous_rep_target: rec.previousRepTarget,
      confidence: rec.confidence,
      data_completeness: rec.dataCompleteness,
      analyzed_session_count: rec.analyzedSessionCount,
      generated_at_iso: rec.generatedAtIso,
      resolved_at_iso: rec.resolvedAtIso,
      resolution_source: rec.resolutionSource,
      requires_user_approval: rec.requiresUserApproval,
    };
  }

  private handleGetLatestRecommendation(): ToolExecutionResult {
    const { target } = this.selectTargetRecommendation();
    if (!target) {
      return {
        success: true,
        tool: 'get_latest_workout_recommendation',
        message: 'No workout target recommendations have been generated yet.',
        data: {
          has_recommendation: false,
          has_pending_recommendation: false,
          current_target_reps: this.getState().workout.targetReps,
          recommendation: null,
        },
      };
    }

    const isPending = target.recommendationStatus === 'pending_approval';
    return {
      success: true,
      tool: 'get_latest_workout_recommendation',
      message: isPending
        ? `Pending ${target.recommendationCategory} recommendation: ${target.suggestedRepTarget} reps (confidence: ${target.confidence}).`
        : `No pending recommendation right now; latest recommendation was ${target.recommendationStatus} (${target.suggestedRepTarget} reps).`,
      data: {
        has_recommendation: true,
        has_pending_recommendation: isPending,
        current_target_reps: this.getState().workout.targetReps,
        recommendation: this.formatSafeRecommendationSummary(target),
      },
    };
  }

  private handleExplainRecommendation(
    args: ToolArgsMap['explain_workout_recommendation'],
  ): ToolExecutionResult {
    const { target, hasAnyRecords } = this.selectTargetRecommendation(args.recommendation_id);
    if (!target) {
      if (args.recommendation_id) {
        return {
          success: false,
          tool: 'explain_workout_recommendation',
          code: 'RECOMMENDATION_NOT_FOUND',
          message: `Recommendation "${args.recommendation_id}" was not found.`,
        };
      }
      return {
        success: true,
        tool: 'explain_workout_recommendation',
        message: hasAnyRecords
          ? 'No matching recommendation record was found.'
          : 'No recommendations have been generated yet to explain.',
        data: {
          has_recommendation: false,
          explanation: null,
        },
      };
    }

    return {
      success: true,
      tool: 'explain_workout_recommendation',
      message: target.rationale,
      data: {
        has_recommendation: true,
        ...this.formatSafeRecommendationSummary(target),
        rationale: target.rationale,
        supporting_evidence: target.supportingEvidence,
        warnings: target.warnings,
      },
    };
  }

  private async handleGetRecommendationAnalytics(): Promise<ToolExecutionResult> {
    try {
      const analytics = await this.fetchAnalytics();
      return {
        success: true,
        tool: 'get_recommendation_analytics',
        message: analytics.summary,
        data: {
          total_recorded: analytics.totalRecorded,
          approved_count: analytics.approvedCount,
          dismissed_count: analytics.dismissedCount,
          pending_count: analytics.pendingCount,
          superseded_count: analytics.supersededCount,
          resolved_count: analytics.resolvedCount,
          acceptance_rate: analytics.acceptanceRate,
          dismissal_rate: analytics.dismissalRate,
          most_frequent_category: analytics.mostFrequentCategory,
          recent_history: analytics.history.slice(0, 5),
          effectiveness: analytics.effectiveness,
          summary: analytics.summary,
        },
      };
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : 'Unable to reach recommendation analytics API.';
      return {
        success: false,
        tool: 'get_recommendation_analytics',
        code: 'ANALYTICS_UNAVAILABLE',
        message: `Recommendation analytics could not be loaded: ${reason}`,
      };
    }
  }

  private handleResolveRecommendation(
    toolName: 'approve_workout_recommendation' | 'dismiss_workout_recommendation',
    nextStatus: 'approved' | 'dismissed',
    args:
      | ToolArgsMap['approve_workout_recommendation']
      | ToolArgsMap['dismiss_workout_recommendation'],
    nowMs: number,
  ): ToolExecutionResult {
    const records = this.recommendationStorage.loadRecords();
    const target = records.find((r) => r.recommendationId === args.recommendation_id);

    if (!target) {
      return {
        success: false,
        tool: toolName,
        code: 'RECOMMENDATION_NOT_FOUND',
        message: `Recommendation "${args.recommendation_id}" was not found.`,
      };
    }

    if (target.recommendationStatus === 'superseded') {
      return {
        success: false,
        tool: toolName,
        code: 'RECOMMENDATION_SUPERSEDED',
        message: `Recommendation "${args.recommendation_id}" has been superseded and can no longer be ${nextStatus}.`,
      };
    }

    if (target.recommendationStatus !== 'pending_approval') {
      return {
        success: false,
        tool: toolName,
        code: 'RECOMMENDATION_ALREADY_RESOLVED',
        message: `Recommendation "${args.recommendation_id}" was already ${target.recommendationStatus}.`,
      };
    }

    const state = this.getState();
    if (nextStatus === 'approved' && state.workout.status === 'active') {
      return {
        success: false,
        tool: toolName,
        code: 'WORKOUT_ACTIVE_TARGET_LOCKED',
        message:
          'Cannot update workout target repetitions while a workout is actively running. Pause or finish the current workout first, then approve the recommendation.',
        details: {
          next_eligible_action: 'pause_workout or end_workout',
          workout_status: state.workout.status,
        },
      };
    }

    const auth = this.confirmationGate.authorizeExecution(toolName, args, nowMs);
    this.syncConfirmationToStore(nowMs);
    if (!auth.ok) {
      return {
        success: false,
        tool: toolName,
        code: auth.code,
        message: auth.message,
        details: auth.pending ? { confirmation_id: auth.pending.id } : undefined,
      };
    }

    if (
      nextStatus === 'approved' &&
      (target.suggestedRepTarget < 1 || target.suggestedRepTarget > 50)
    ) {
      return {
        success: false,
        tool: toolName,
        code: 'INVALID_ARGUMENTS',
        message: `Suggested target (${target.suggestedRepTarget}) is outside allowed bounds.`,
      };
    }

    const nowIso = new Date(nowMs).toISOString();
    const transition = transitionRecommendationLifecycle(
      this.recommendationStorage,
      args.recommendation_id,
      nextStatus,
      'voice',
      nowIso,
    );

    if (!transition.ok) {
      return {
        success: false,
        tool: toolName,
        code:
          transition.code === 'STORAGE_ERROR'
            ? 'PERSISTENCE_FAILED'
            : transition.code === 'INVALID_STATE'
              ? 'RECOMMENDATION_ALREADY_RESOLVED'
              : 'RECOMMENDATION_NOT_FOUND',
        message: transition.error,
      };
    }

    if (nextStatus === 'approved') {
      const applied = state.applyApprovedWorkoutTarget(target);
      if (!applied) {
        return {
          success: false,
          tool: toolName,
          code: 'TOOL_EXECUTION_FAILED',
          message: 'Failed to apply approved target repetitions to workout state.',
        };
      }
      return {
        success: true,
        tool: toolName,
        message: `Recommendation approved. Your squat target is now ${transition.record.suggestedRepTarget} repetitions.`,
        data: {
          ...this.formatSafeRecommendationSummary(transition.record),
          current_target_reps: this.getState().workout.targetReps,
        },
      };
    }

    state.bumpRecommendationRevision();
    return {
      success: true,
      tool: toolName,
      message: `Recommendation dismissed. Your squat target stays at ${this.getState().workout.targetReps} repetitions.`,
      data: {
        ...this.formatSafeRecommendationSummary(transition.record),
        current_target_reps: this.getState().workout.targetReps,
      },
    };
  }

  private handleGetTrainerMemory(
    args: ToolArgsMap['get_trainer_memory'],
  ): ToolExecutionResult {
    const allRecords = this.memoryStorage.loadRecords();
    const confirmed = getConfirmedPreferences(allRecords, args.category);
    const pending = getPendingSuggestions(allRecords);
    const retrieved = retrieveRelevantTrainerContext(allRecords, args.intent ?? 'general');

    if (confirmed.length === 0) {
      return {
        success: true,
        tool: 'get_trainer_memory',
        message: args.category
          ? `No confirmed preference is saved for "${args.category}".`
          : 'No confirmed trainer preferences are saved yet.',
        data: {
          scope: 'current_browser_profile',
          confirmed_count: 0,
          pending_suggestions_count: pending.length,
          preferences: [],
          relevant_context: retrieved,
        },
      };
    }

    return {
      success: true,
      tool: 'get_trainer_memory',
      message: `Retrieved ${confirmed.length} confirmed trainer preference(s).`,
      data: {
        scope: 'current_browser_profile',
        confirmed_count: confirmed.length,
        pending_suggestions_count: pending.length,
        preferences: confirmed.map((r) => ({
          id: r.id,
          category: r.category,
          value: r.value,
          formatted_value: formatPreferenceValue(r.category, r.value),
          source: r.source,
          confirmation_status: r.confirmationStatus,
          updated_at_iso: r.updatedAtIso,
        })),
        relevant_context: retrieved,
      },
    };
  }

  private handleSaveTrainerPreference(
    args: ToolArgsMap['save_trainer_preference'],
    nowMs: number,
  ): ToolExecutionResult {
    const validatedValue = validateCategoryPreferenceValue(args.category, args.value);
    if (!validatedValue.ok) {
      return {
        success: false,
        tool: 'save_trainer_preference',
        code: 'INVALID_ARGUMENTS',
        message: validatedValue.error,
      };
    }

    const existingRecords = this.memoryStorage.loadRecords();
    const currentConfirmed = getConfirmedPreference(existingRecords, args.category);

    // Prevent duplicate writes when Gemini retries an identical confirmed preference.
    if (
      currentConfirmed &&
      JSON.stringify(currentConfirmed.value) === JSON.stringify(validatedValue.value)
    ) {
      return {
        success: true,
        tool: 'save_trainer_preference',
        message: `Preference "${args.category}" is already saved as ${formatPreferenceValue(args.category, currentConfirmed.value)}.`,
        data: {
          category: args.category,
          value: currentConfirmed.value,
          unchanged: true,
          source: currentConfirmed.source,
          confirmation_status: currentConfirmed.confirmationStatus,
        },
      };
    }

    const canonicalArgs = {
      category: args.category,
      value: validatedValue.value,
      user_confirmed: args.user_confirmed,
    };

    const auth = this.confirmationGate.authorizeExecution(
      'save_trainer_preference',
      canonicalArgs,
      nowMs,
    );
    this.syncConfirmationToStore(nowMs);
    if (!auth.ok) {
      const formattedNew = formatPreferenceValue(args.category, validatedValue.value);
      const replaceHint = currentConfirmed
        ? ` This will replace your current saved value (${formatPreferenceValue(args.category, currentConfirmed.value)}).`
        : '';
      return {
        success: false,
        tool: 'save_trainer_preference',
        code: auth.code,
        message: `${auth.message}${replaceHint} Proposed value: ${formattedNew}.`,
        details: auth.pending
          ? {
              confirmation_id: auth.pending.id,
              ...(currentConfirmed ? { previous_value: currentConfirmed.value } : {}),
            }
          : undefined,
      };
    }

    const saved = saveConfirmedPreferenceToStorage(this.memoryStorage, {
      category: args.category,
      value: validatedValue.value,
      source: 'explicit_user',
      nowIso: new Date(nowMs).toISOString(),
    });
    if (!saved.ok) {
      return {
        success: false,
        tool: 'save_trainer_preference',
        code: saved.code === 'PERSISTENCE_FAILED' ? 'PERSISTENCE_FAILED' : 'INVALID_ARGUMENTS',
        message: saved.error,
      };
    }

    this.getState().setTrainerMemoryRecords(saved.records);
    const formatted = formatPreferenceValue(args.category, validatedValue.value);
    return {
      success: true,
      tool: 'save_trainer_preference',
      message: saved.previousValue !== null && saved.previousValue !== undefined
        ? `Updated your ${args.category.replace(/_/g, ' ')} preference to ${formatted}.`
        : `Saved ${formatted} as your ${args.category.replace(/_/g, ' ')} preference.`,
      data: {
        category: args.category,
        value: saved.record?.value ?? validatedValue.value,
        previous_value: saved.previousValue ?? null,
        unchanged: Boolean(saved.unchanged),
        source: 'explicit_user',
        confirmation_status: 'confirmed',
      },
    };
  }

  private handleDeleteTrainerPreference(
    args: ToolArgsMap['delete_trainer_preference'],
    nowMs: number,
  ): ToolExecutionResult {
    const clearAll = args.clear_all === true;
    if (!clearAll && !args.category) {
      return {
        success: false,
        tool: 'delete_trainer_preference',
        code: 'INVALID_ARGUMENTS',
        message: 'Provide a preference category to delete or set clear_all=true.',
      };
    }

    const existingRecords = this.memoryStorage.loadRecords();
    if (!clearAll && args.category) {
      const exists = existingRecords.some((r) => r.category === args.category);
      if (!exists) {
        return {
          success: false,
          tool: 'delete_trainer_preference',
          code: 'MEMORY_NOT_FOUND',
          message: `No saved preference found for "${args.category}".`,
        };
      }
    } else if (clearAll && existingRecords.length === 0) {
      return {
        success: false,
        tool: 'delete_trainer_preference',
        code: 'MEMORY_NOT_FOUND',
        message: 'No saved trainer preferences exist to clear.',
      };
    }

    const auth = this.confirmationGate.authorizeExecution(
      'delete_trainer_preference',
      args as Record<string, unknown>,
      nowMs,
    );
    this.syncConfirmationToStore(nowMs);
    if (!auth.ok) {
      return {
        success: false,
        tool: 'delete_trainer_preference',
        code: auth.code,
        message: auth.message,
        details: auth.pending ? { confirmation_id: auth.pending.id } : undefined,
      };
    }

    const deleted = deleteTrainerPreferenceFromStorage(this.memoryStorage, {
      category: args.category,
      clearAll,
    });
    if (!deleted.ok) {
      return {
        success: false,
        tool: 'delete_trainer_preference',
        code: deleted.code === 'PERSISTENCE_FAILED' ? 'PERSISTENCE_FAILED' : 'MEMORY_NOT_FOUND',
        message: deleted.error,
      };
    }

    this.getState().setTrainerMemoryRecords(deleted.records);
    return {
      success: true,
      tool: 'delete_trainer_preference',
      message: clearAll
        ? 'Cleared all saved trainer preferences. Workout history and personal records remain intact.'
        : `Deleted your saved ${args.category?.replace(/_/g, ' ')} preference.`,
      data: {
        deleted_count: deleted.deletedCount ?? 0,
        deleted_categories: deleted.deletedCategories ?? [],
        remaining_count: deleted.records.length,
      },
    };
  }

  private handleListAvailableExercises(): ToolExecutionResult {
    const list = EXERCISE_CATALOGUE.map((ex) => ({
      exercise_id: ex.exerciseId,
      display_name: ex.displayName,
      measurement_type: ex.measurementType,
      recommended_camera_orientation: ex.recommendedCameraOrientation,
      tracking_engine_available: true,
      reference_3d_available: true,
      target_muscles: ex.targetMuscles,
    }));
    return {
      success: true,
      tool: 'list_available_exercises',
      message: `Listed ${list.length} supported FORMOS exercises.`,
      data: { count: list.length, exercises: list },
    };
  }

  private handleSelectExercise(
    args: ToolArgsMap['select_exercise'],
    nowMs: number,
  ): ToolExecutionResult {
    const state = this.getState();
    const isActiveWorkout =
      state.workout.status === 'active' ||
      state.workout.status === 'paused' ||
      state.workout.status === 'resting';

    if (isActiveWorkout) {
      const auth = this.confirmationGate.authorizeExecution(
        'select_exercise',
        args as Record<string, unknown>,
        nowMs,
      );
      this.syncConfirmationToStore(nowMs);
      if (!auth.ok) {
        return {
          success: false,
          tool: 'select_exercise',
          code: auth.code,
          message: auth.message,
          details: auth.pending ? { confirmation_id: auth.pending.id } : undefined,
        };
      }
    }

    const ok = state.selectExercise(args.exercise_id, isActiveWorkout);
    if (!ok) {
      return {
        success: false,
        tool: 'select_exercise',
        code: 'INVALID_ARGUMENTS',
        message: `Unable to select exercise "${args.exercise_id}".`,
      };
    }

    const def = getExerciseDefinition(args.exercise_id);
    return {
      success: true,
      tool: 'select_exercise',
      message: `Selected ${def.displayName} (${def.measurementType.replace(/_/g, ' ')}).`,
      data: {
        exercise_id: def.exerciseId,
        display_name: def.displayName,
        measurement_type: def.measurementType,
        recommended_camera_orientation: def.recommendedCameraOrientation,
      },
    };
  }

  private handleGetExerciseInstructions(
    args: ToolArgsMap['get_exercise_instructions'],
  ): ToolExecutionResult {
    const state = this.getState();
    const targetId =
      args.exercise_id ??
      (isSupportedExerciseId(state.workout.exerciseId)
        ? state.workout.exerciseId
        : 'bodyweight_squat');
    const def = getExerciseDefinition(targetId);
    return {
      success: true,
      tool: 'get_exercise_instructions',
      message: `${def.displayName}: ${def.instructions.join(' ')}`,
      data: {
        exercise_id: def.exerciseId,
        display_name: def.displayName,
        measurement_type: def.measurementType,
        recommended_camera_orientation: def.recommendedCameraOrientation,
        target_muscles: def.targetMuscles,
        instructions: def.instructions,
        coaching_tips: def.coachingTips,
        safety_considerations: def.safetyConsiderations,
      },
    };
  }

  private handleUpdateHoldTarget(
    args: ToolArgsMap['update_hold_target'],
  ): ToolExecutionResult {
    const state = this.getState();
    if (
      state.workout.status === 'active' ||
      state.workout.status === 'paused' ||
      state.workout.status === 'resting'
    ) {
      return {
        success: false,
        tool: 'update_hold_target',
        code: 'WORKOUT_ACTIVE_TARGET_LOCKED',
        message:
          'Hold-duration targets are locked while a workout session is active, paused, or resting.',
      };
    }
    state.setHoldTargetSeconds(args.hold_seconds);
    return {
      success: true,
      tool: 'update_hold_target',
      message: `Updated timed-hold target to ${args.hold_seconds} seconds.`,
      data: {
        hold_target_seconds: this.getState().workout.holdTargetSeconds ?? args.hold_seconds,
      },
    };
  }
}

export function createDefaultActionExecutor(
  getState: () => ReturnType<typeof useAppStore.getState>,
): ActionExecutor {
  return new ActionExecutor({
    getState,
    storage: defaultWorkoutStorage,
    recommendationStorage: defaultRecommendationStorage,
    memoryStorage: defaultTrainerMemoryStorage,
    confirmationGate: new ConfirmationGate(),
  });
}

export type { RegisteredToolName };

import type { WorkoutStatus } from '../types/contracts.js';

export const MIN_REST_SECONDS = 5;
export const MAX_REST_SECONDS = 600;
export const MIN_REST_EXTEND_SECONDS = 5;
export const MAX_REST_EXTEND_SECONDS = 300;
export const DEFAULT_REST_SECONDS = 60;

export type SessionCompletionClassification = 'completed' | 'incomplete' | 'cancelled';

export const WORKOUT_LEGAL_TRANSITIONS: Readonly<Record<WorkoutStatus, readonly WorkoutStatus[]>> = {
  idle: ['ready', 'active', 'cancelled'],
  planning: ['ready', 'active', 'cancelled', 'idle'],
  ready: ['active', 'cancelled', 'idle'],
  active: ['paused', 'resting', 'completed', 'cancelled'],
  paused: ['active', 'resting', 'completed', 'cancelled'],
  resting: ['active', 'paused', 'completed', 'cancelled'],
  completed: ['idle', 'ready'],
  cancelled: ['idle', 'ready'],
};

export function canTransitionWorkoutStatus(from: WorkoutStatus, to: WorkoutStatus): boolean {
  if (from === to) return false;
  return WORKOUT_LEGAL_TRANSITIONS[from].includes(to);
}

export type LifecycleValidationCode =
  | 'TRACKING_UNAVAILABLE'
  | 'WORKOUT_ALREADY_ACTIVE'
  | 'WORKOUT_NOT_FOUND'
  | 'WORKOUT_ALREADY_PAUSED'
  | 'WORKOUT_NOT_PAUSED'
  | 'WORKOUT_NOT_ACTIVE'
  | 'WORKOUT_ALREADY_FINISHED'
  | 'REST_ALREADY_ACTIVE'
  | 'REST_NOT_ACTIVE'
  | 'INVALID_TRANSITION'
  | 'INVALID_REST_DURATION';

export type LifecycleValidationResult =
  | { ok: true }
  | { ok: false; code: LifecycleValidationCode; message: string };

export function validateStartWorkout(
  status: WorkoutStatus,
  cameraActive: boolean,
  poseModelError = false,
): LifecycleValidationResult {
  if (status === 'active') {
    return {
      ok: false,
      code: 'WORKOUT_ALREADY_ACTIVE',
      message: 'A workout is already active. Pause or end it before starting a new one.',
    };
  }
  if (status === 'paused' || status === 'resting') {
    return {
      ok: false,
      code: 'WORKOUT_ALREADY_ACTIVE',
      message: `A workout is currently ${status}. Resume or end it instead of overwriting it.`,
    };
  }
  if (!cameraActive || poseModelError) {
    return {
      ok: false,
      code: 'TRACKING_UNAVAILABLE',
      message:
        'Cannot start workout because the webcam and pose tracking system are not active. Start the camera first.',
    };
  }
  if (status === 'completed' || status === 'cancelled') {
    return {
      ok: false,
      code: 'INVALID_TRANSITION',
      message: `Cannot start directly from "${status}". Reset or start a new session first.`,
    };
  }
  if (!canTransitionWorkoutStatus(status, 'active')) {
    return {
      ok: false,
      code: 'INVALID_TRANSITION',
      message: `Cannot start workout from "${status}".`,
    };
  }
  return { ok: true };
}

export function validatePauseWorkout(
  status: WorkoutStatus,
  hasSession: boolean,
): LifecycleValidationResult {
  if (status === 'paused') {
    return {
      ok: false,
      code: 'WORKOUT_ALREADY_PAUSED',
      message: 'The workout is already paused.',
    };
  }
  if (status === 'idle' || status === 'ready' || !hasSession) {
    return {
      ok: false,
      code: 'WORKOUT_NOT_FOUND',
      message: 'There is no active workout to pause.',
    };
  }
  if (status !== 'active' && status !== 'resting') {
    return {
      ok: false,
      code: 'WORKOUT_NOT_ACTIVE',
      message: `Cannot pause workout while status is "${status}".`,
    };
  }
  return { ok: true };
}

export function validateResumeWorkout(
  status: WorkoutStatus,
  hasSession: boolean,
): LifecycleValidationResult {
  if (status === 'idle' || status === 'ready' || !hasSession) {
    return {
      ok: false,
      code: 'WORKOUT_NOT_FOUND',
      message: 'There is no workout to resume.',
    };
  }
  if (status !== 'paused' && status !== 'resting') {
    return {
      ok: false,
      code: 'WORKOUT_NOT_PAUSED',
      message: `Cannot resume because the workout is "${status}", not paused or resting.`,
    };
  }
  return { ok: true };
}

export function validateStartRest(
  status: WorkoutStatus,
  hasSession: boolean,
  seconds: number,
): LifecycleValidationResult {
  if (!Number.isInteger(seconds) || seconds < MIN_REST_SECONDS || seconds > MAX_REST_SECONDS) {
    return {
      ok: false,
      code: 'INVALID_REST_DURATION',
      message: `Rest duration must be an integer between ${MIN_REST_SECONDS} and ${MAX_REST_SECONDS} seconds.`,
    };
  }
  if (status === 'resting') {
    return {
      ok: false,
      code: 'REST_ALREADY_ACTIVE',
      message: 'A rest timer is already running. Extend or skip the current rest instead.',
    };
  }
  if (status === 'idle' || status === 'ready' || !hasSession) {
    return {
      ok: false,
      code: 'WORKOUT_NOT_FOUND',
      message: 'Start a workout before starting a rest timer.',
    };
  }
  if (status !== 'active' && status !== 'paused') {
    return {
      ok: false,
      code: 'WORKOUT_NOT_ACTIVE',
      message: `Cannot start rest while workout status is "${status}".`,
    };
  }
  return { ok: true };
}

export function validateExtendRest(
  status: WorkoutStatus,
  additionalSeconds: number,
): LifecycleValidationResult {
  if (status !== 'resting') {
    return {
      ok: false,
      code: 'REST_NOT_ACTIVE',
      message: 'There is no active rest timer to extend.',
    };
  }
  if (
    !Number.isInteger(additionalSeconds) ||
    additionalSeconds < MIN_REST_EXTEND_SECONDS ||
    additionalSeconds > MAX_REST_EXTEND_SECONDS
  ) {
    return {
      ok: false,
      code: 'INVALID_REST_DURATION',
      message: `Rest extension must be an integer between ${MIN_REST_EXTEND_SECONDS} and ${MAX_REST_EXTEND_SECONDS} seconds.`,
    };
  }
  return { ok: true };
}

export function validateSkipRest(status: WorkoutStatus): LifecycleValidationResult {
  if (status !== 'resting') {
    return {
      ok: false,
      code: 'REST_NOT_ACTIVE',
      message: 'There is no active rest timer to skip.',
    };
  }
  return { ok: true };
}

export function validateEndWorkout(
  status: WorkoutStatus,
  hasSession: boolean,
): LifecycleValidationResult {
  if (status === 'idle' || status === 'ready' || !hasSession) {
    return {
      ok: false,
      code: 'WORKOUT_NOT_FOUND',
      message: 'There is no active, paused, or resting workout to end.',
    };
  }
  if (status === 'completed' || status === 'cancelled') {
    return {
      ok: false,
      code: 'WORKOUT_NOT_ACTIVE',
      message: `This workout has already been ${status}.`,
    };
  }
  if (status !== 'active' && status !== 'paused' && status !== 'resting') {
    return {
      ok: false,
      code: 'INVALID_TRANSITION',
      message: `Cannot end workout while status is "${status}".`,
    };
  }
  return { ok: true };
}

export function validateCancelWorkout(status: WorkoutStatus): LifecycleValidationResult {
  if (status === 'idle') {
    return {
      ok: false,
      code: 'WORKOUT_NOT_FOUND',
      message: 'There is no prepared or active workout to cancel.',
    };
  }
  if (status === 'completed' || status === 'cancelled') {
    return {
      ok: false,
      code: 'WORKOUT_ALREADY_FINISHED',
      message: `Cannot cancel a workout that is already ${status}.`,
    };
  }
  if (!canTransitionWorkoutStatus(status, 'cancelled')) {
    return {
      ok: false,
      code: 'INVALID_TRANSITION',
      message: `Cannot cancel workout from "${status}".`,
    };
  }
  return { ok: true };
}

/**
 * Computes non-negative remaining rest seconds from a single authoritative end timestamp.
 */
export function computeRestRemainingSeconds(restEndsAtMs: number | null, nowMs: number): number {
  if (restEndsAtMs === null || !Number.isFinite(restEndsAtMs)) {
    return 0;
  }
  return Math.max(0, Math.ceil((restEndsAtMs - nowMs) / 1000));
}

/**
 * Classifies an ended session consistently:
 * - Explicitly cancelled -> 'cancelled'
 * - For timed holds: >= 3000ms valid hold duration -> 'completed', else 'incomplete'
 * - For repetition exercises: >= 1 valid repetition -> 'completed', else 'incomplete'
 */
export function classifyWorkoutSessionStatus(
  validReps: number,
  isCancelled = false,
  validHoldDurationMs = 0,
  measurementType: 'repetitions' | 'timed_hold' = 'repetitions',
): SessionCompletionClassification {
  if (isCancelled) {
    return 'cancelled';
  }
  if (measurementType === 'timed_hold') {
    return Number.isFinite(validHoldDurationMs) && validHoldDurationMs >= 3000
      ? 'completed'
      : 'incomplete';
  }
  if (!Number.isFinite(validReps) || validReps <= 0) {
    return 'incomplete';
  }
  return 'completed';
}

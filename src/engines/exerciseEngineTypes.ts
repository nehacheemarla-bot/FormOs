import type { ExerciseMeasurementType, SupportedExerciseId } from '../exercises/exerciseTypes.js';
import type { PoseFrame } from '../types/contracts.js';

export interface ExerciseRepetitionEvent {
  repNumber: number;
  exerciseId: SupportedExerciseId;
  timestampMs: number;
  durationMs: number;
  metrics: Record<string, number | string | null>;
}

export interface ExerciseIncompleteRepEvent {
  attemptIndex: number;
  exerciseId: SupportedExerciseId;
  timestampMs: number;
  reason: string;
}

export interface ExerciseCoachingCandidate {
  id: string;
  exerciseId: SupportedExerciseId;
  code: string;
  message: string;
  severity: 'info' | 'warning' | 'error';
  measuredValue: number | string | null;
  timestampMs: number;
}

export interface ExerciseEngineSnapshot {
  exerciseId: SupportedExerciseId;
  measurementType: ExerciseMeasurementType;
  timestampMs: number;
  trackingConfidence: number | null;
  movementState: string;
  trackingPaused: boolean;
  validReps: number;
  incompleteReps: number;
  holdDurationMs: number;
  validRepEvents: ExerciseRepetitionEvent[];
  incompleteRepEvents: ExerciseIncompleteRepEvent[];
  measurements: Record<string, number | string | null>;
  coachingCandidates: ExerciseCoachingCandidate[];
}

/**
 * Shared deterministic tracking engine contract across supported exercises.
 * Every exercise engine accepts PoseFrame telemetry and emits normalized reps, holds,
 * exercise-specific measurements, and coaching candidates independently of React or Gemini.
 */
export interface ExerciseTrackingEngine {
  readonly exerciseId: SupportedExerciseId;
  processFrame: (frame: PoseFrame, imageAspectRatio?: number) => ExerciseEngineSnapshot;
  reset: () => ExerciseEngineSnapshot;
  pause: () => ExerciseEngineSnapshot;
  resume: () => ExerciseEngineSnapshot;
  handleTrackingLoss: (timestampMs?: number) => ExerciseEngineSnapshot;
  stopTracking: () => ExerciseEngineSnapshot;
  getSnapshot: (nowMs?: number) => ExerciseEngineSnapshot;
}

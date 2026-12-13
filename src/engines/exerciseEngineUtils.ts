import { computeAngleDeg, type Vec3 } from './poseGeometry.js';
import type { PoseFrame, PoseLandmark } from '../types/contracts.js';
import type {
  ExerciseCoachingCandidate,
  ExerciseEngineSnapshot,
  ExerciseIncompleteRepEvent,
  ExerciseRepetitionEvent,
  ExerciseTrackingEngine,
} from './exerciseEngineTypes.js';
import type { ExerciseMeasurementType, SupportedExerciseId } from '../exercises/exerciseTypes.js';

export const FULL_POSE_INDEX = {
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
  LEFT_FOOT_INDEX: 31,
  RIGHT_FOOT_INDEX: 32,
} as const;

export const ENGINE_DEFAULT_MIN_VISIBILITY = 0.45;
const EPSILON = 1e-6;

export function isLandmarkVisible(
  lm: PoseLandmark | undefined,
  minVisibility = ENGINE_DEFAULT_MIN_VISIBILITY,
): lm is PoseLandmark {
  if (
    !lm ||
    !Number.isFinite(lm.x) ||
    !Number.isFinite(lm.y) ||
    !Number.isFinite(lm.z)
  ) {
    return false;
  }
  if (typeof lm.visibility !== 'number') {
    return true;
  }
  return Number.isFinite(lm.visibility) && lm.visibility >= minVisibility;
}

export function getJointPoint(
  frame: PoseFrame,
  index: number,
  imageAspectRatio = 16 / 9,
  minVisibility = ENGINE_DEFAULT_MIN_VISIBILITY,
): Vec3 | null {
  const img = frame.landmarks[index];
  if (!isLandmarkVisible(img, minVisibility)) {
    return null;
  }
  const wlm = frame.worldLandmarks?.[index];
  if (
    wlm &&
    Number.isFinite(wlm.x) &&
    Number.isFinite(wlm.y) &&
    Number.isFinite(wlm.z)
  ) {
    return { x: wlm.x, y: wlm.y, z: wlm.z };
  }
  return { x: img.x * imageAspectRatio, y: img.y, z: 0 };
}

export function getImageJointPoint(
  frame: PoseFrame,
  index: number,
  imageAspectRatio = 16 / 9,
  minVisibility = ENGINE_DEFAULT_MIN_VISIBILITY,
): Vec3 | null {
  const img = frame.landmarks[index];
  if (!isLandmarkVisible(img, minVisibility)) {
    return null;
  }
  return { x: img.x * imageAspectRatio, y: img.y, z: 0 };
}

export function computeAngleAtJoint(
  frame: PoseFrame,
  idxA: number,
  idxB: number,
  idxC: number,
  imageAspectRatio = 16 / 9,
  minVisibility = ENGINE_DEFAULT_MIN_VISIBILITY,
): number | null {
  const a = getJointPoint(frame, idxA, imageAspectRatio, minVisibility);
  const b = getJointPoint(frame, idxB, imageAspectRatio, minVisibility);
  const c = getJointPoint(frame, idxC, imageAspectRatio, minVisibility);
  if (!a || !b || !c) return null;
  return computeAngleDeg(a, b, c);
}

export function midpoint3(a: Vec3 | null, b: Vec3 | null): Vec3 | null {
  if (a && b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
  }
  return a ?? b;
}

export function dist3(a: Vec3 | null, b: Vec3 | null): number | null {
  if (!a || !b) return null;
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function meanFinite(values: Array<number | null>): number | null {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (valid.length === 0) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

export function emaSmooth(prev: number | null, next: number | null, alpha = 0.35): number | null {
  if (next === null || !Number.isFinite(next)) return prev;
  if (prev === null || !Number.isFinite(prev)) return next;
  return alpha * next + (1 - alpha) * prev;
}

export function computeBodyLineDeviationDeg(
  frame: PoseFrame,
  imageAspectRatio = 16 / 9,
  minVisibility = ENGINE_DEFAULT_MIN_VISIBILITY,
): number | null {
  const ls = getJointPoint(frame, FULL_POSE_INDEX.LEFT_SHOULDER, imageAspectRatio, minVisibility);
  const rs = getJointPoint(frame, FULL_POSE_INDEX.RIGHT_SHOULDER, imageAspectRatio, minVisibility);
  const lh = getJointPoint(frame, FULL_POSE_INDEX.LEFT_HIP, imageAspectRatio, minVisibility);
  const rh = getJointPoint(frame, FULL_POSE_INDEX.RIGHT_HIP, imageAspectRatio, minVisibility);
  const la = getJointPoint(frame, FULL_POSE_INDEX.LEFT_ANKLE, imageAspectRatio, minVisibility);
  const ra = getJointPoint(frame, FULL_POSE_INDEX.RIGHT_ANKLE, imageAspectRatio, minVisibility);

  const shoulder = midpoint3(ls, rs);
  const hip = midpoint3(lh, rh);
  const ankle = midpoint3(la, ra);
  if (!shoulder || !hip || !ankle) return null;

  const angle = computeAngleDeg(shoulder, hip, ankle);
  if (angle === null) return null;
  return Math.round(Math.abs(180 - angle) * 10) / 10;
}

export function computeTorsoScaleSafe(
  frame: PoseFrame,
  imageAspectRatio = 16 / 9,
  minVisibility = ENGINE_DEFAULT_MIN_VISIBILITY,
): number | null {
  const sh = midpoint3(
    getImageJointPoint(frame, FULL_POSE_INDEX.LEFT_SHOULDER, imageAspectRatio, minVisibility),
    getImageJointPoint(frame, FULL_POSE_INDEX.RIGHT_SHOULDER, imageAspectRatio, minVisibility),
  );
  const hp = midpoint3(
    getImageJointPoint(frame, FULL_POSE_INDEX.LEFT_HIP, imageAspectRatio, minVisibility),
    getImageJointPoint(frame, FULL_POSE_INDEX.RIGHT_HIP, imageAspectRatio, minVisibility),
  );
  const d = dist3(sh, hp);
  return d !== null && d > EPSILON ? d : null;
}

export function computeAverageVisibility(landmarks: PoseLandmark[]): number | null {
  if (!landmarks || landmarks.length === 0) return null;
  let sum = 0;
  let count = 0;
  for (const lm of landmarks) {
    if (typeof lm.visibility === 'number' && Number.isFinite(lm.visibility)) {
      sum += Math.min(1, Math.max(0, lm.visibility));
      count += 1;
    }
  }
  return count > 0 ? Math.round((sum / count) * 1000) / 1000 : null;
}

export function hasAnyRequiredJoints(
  frame: PoseFrame,
  indices: readonly number[],
  minVisibility = ENGINE_DEFAULT_MIN_VISIBILITY,
): boolean {
  return indices.some((idx) => isLandmarkVisible(frame.landmarks[idx], minVisibility));
}

/**
 * Shared stateful base helper handling pause/resume, tracking loss, immutable snapshot emission,
 * bounded history, and coaching candidate accumulation for deterministic multi-exercise engines.
 */
export abstract class BaseExerciseEngine implements ExerciseTrackingEngine {
  abstract readonly exerciseId: SupportedExerciseId;
  abstract readonly measurementType: ExerciseMeasurementType;

  protected movementState = 'idle';
  protected trackingPaused = false;
  protected lastTimestampMs = 0;
  protected lastConfidence: number | null = null;
  protected validReps = 0;
  protected incompleteReps = 0;
  protected holdDurationMs = 0;
  protected validRepEvents: ExerciseRepetitionEvent[] = [];
  protected incompleteRepEvents: ExerciseIncompleteRepEvent[] = [];
  protected liveCoaching: ExerciseCoachingCandidate[] = [];
  protected currentMeasurements: Record<string, number | string | null> = {};

  processFrame(frame: PoseFrame, imageAspectRatio = 16 / 9): ExerciseEngineSnapshot {
    this.lastTimestampMs = frame.timestampMs;
    this.lastConfidence = computeAverageVisibility(frame.landmarks);

    if (this.trackingPaused) {
      return this.getSnapshot(frame.timestampMs);
    }

    if (
      !frame.trackingOk ||
      frame.landmarks.length < 33 ||
      (this.lastConfidence !== null && this.lastConfidence < ENGINE_DEFAULT_MIN_VISIBILITY)
    ) {
      return this.handleTrackingLoss(frame.timestampMs);
    }

    this.liveCoaching = [];
    this.evaluateFrame(frame, imageAspectRatio);
    return this.getSnapshot(frame.timestampMs);
  }

  protected abstract evaluateFrame(frame: PoseFrame, imageAspectRatio: number): void;
  protected abstract resetExerciseState(): void;
  protected onPauseOrTrackingLost(): void {}

  protected pushCandidate(
    code: string,
    message: string,
    severity: 'info' | 'warning' | 'error',
    measuredValue: number | string | null,
    timestampMs: number,
  ): void {
    this.liveCoaching.push({
      id: `${this.exerciseId}:${code}:${Math.round(timestampMs)}`,
      exerciseId: this.exerciseId,
      code,
      message,
      severity,
      measuredValue,
      timestampMs,
    });
  }

  protected recordValidRep(
    durationMs: number,
    timestampMs: number,
    metrics: Record<string, number | string | null>,
  ): void {
    this.validReps += 1;
    const event: ExerciseRepetitionEvent = {
      repNumber: this.validReps,
      exerciseId: this.exerciseId,
      timestampMs,
      durationMs: Math.max(0, Math.round(durationMs)),
      metrics,
    };
    this.validRepEvents = [event, ...this.validRepEvents].slice(0, 100);
  }

  protected recordIncompleteRep(timestampMs: number, reason: string): void {
    this.incompleteReps += 1;
    const event: ExerciseIncompleteRepEvent = {
      attemptIndex: this.incompleteReps,
      exerciseId: this.exerciseId,
      timestampMs,
      reason,
    };
    this.incompleteRepEvents = [event, ...this.incompleteRepEvents].slice(0, 50);
  }

  reset(): ExerciseEngineSnapshot {
    this.movementState = 'idle';
    this.trackingPaused = false;
    this.lastTimestampMs = 0;
    this.lastConfidence = null;
    this.validReps = 0;
    this.incompleteReps = 0;
    this.holdDurationMs = 0;
    this.validRepEvents = [];
    this.incompleteRepEvents = [];
    this.liveCoaching = [];
    this.currentMeasurements = {};
    this.resetExerciseState();
    return this.getSnapshot(0);
  }

  pause(): ExerciseEngineSnapshot {
    this.trackingPaused = true;
    this.onPauseOrTrackingLost();
    return this.getSnapshot(this.lastTimestampMs);
  }

  resume(): ExerciseEngineSnapshot {
    this.trackingPaused = false;
    if (this.movementState === 'tracking_lost') {
      this.movementState = 'idle';
    }
    return this.getSnapshot(this.lastTimestampMs);
  }

  handleTrackingLoss(timestampMs = this.lastTimestampMs): ExerciseEngineSnapshot {
    this.lastTimestampMs = timestampMs;
    this.movementState = 'tracking_lost';
    this.liveCoaching = [];
    this.onPauseOrTrackingLost();
    this.pushCandidate(
      'tracking_lost',
      'Pose tracking interrupted. Step clearly into camera view.',
      'warning',
      this.lastConfidence,
      timestampMs,
    );
    return this.getSnapshot(timestampMs);
  }

  stopTracking(): ExerciseEngineSnapshot {
    this.onPauseOrTrackingLost();
    return this.getSnapshot(this.lastTimestampMs);
  }

  getSnapshot(nowMs = this.lastTimestampMs): ExerciseEngineSnapshot {
    return {
      exerciseId: this.exerciseId,
      measurementType: this.measurementType,
      timestampMs: nowMs,
      trackingConfidence: this.lastConfidence,
      movementState: this.movementState,
      trackingPaused: this.trackingPaused,
      validReps: this.validReps,
      incompleteReps: this.incompleteReps,
      holdDurationMs: Math.round(this.holdDurationMs),
      validRepEvents: [...this.validRepEvents],
      incompleteRepEvents: [...this.incompleteRepEvents],
      measurements: { ...this.currentMeasurements },
      coachingCandidates: [...this.liveCoaching],
    };
  }
}

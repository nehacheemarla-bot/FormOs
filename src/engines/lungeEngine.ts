import type { PoseFrame } from '../types/contracts.js';
import {
  BaseExerciseEngine,
  computeAngleAtJoint,
  emaSmooth,
  FULL_POSE_INDEX,
  getJointPoint,
  midpoint3,
} from './exerciseEngineUtils.js';

/**
 * Engineering heuristic thresholds for Forward Lunge tracking:
 * - Standing bilateral knee angle >= 155°
 * - Descent trigger: min(leftKnee, rightKnee) < 142°
 * - Lowered threshold: minKnee <= 105°
 * - Ascend exit: minKnee > 118°
 * - Tracks dominant flexed leg separately as leftReps / rightReps when reliable (>= 8° side difference).
 */
export const LUNGE_THRESHOLDS = {
  STANDING_ANGLE_DEG: 155,
  DESCEND_ENTER_DEG: 142,
  LOWERED_ANGLE_DEG: 105,
  ASCEND_EXIT_DEG: 118,
  MIN_REP_DURATION_MS: 550,
} as const;

export class LungeEngine extends BaseExerciseEngine {
  readonly exerciseId = 'forward_lunge' as const;
  readonly measurementType = 'repetitions' as const;

  private smoothedMinKneeDeg: number | null = null;
  private reachedLowered = false;
  private repStartMs: number | null = null;
  private minKneeInRep = 180;
  private activeSideInRep: 'left' | 'right' | 'ambiguous' = 'ambiguous';
  private leftReps = 0;
  private rightReps = 0;

  protected resetExerciseState(): void {
    this.smoothedMinKneeDeg = null;
    this.reachedLowered = false;
    this.repStartMs = null;
    this.minKneeInRep = 180;
    this.activeSideInRep = 'ambiguous';
    this.leftReps = 0;
    this.rightReps = 0;
  }

  protected override onPauseOrTrackingLost(): void {
    this.reachedLowered = false;
    this.repStartMs = null;
  }

  protected evaluateFrame(frame: PoseFrame, imageAspectRatio: number): void {
    const leftKnee = computeAngleAtJoint(
      frame,
      FULL_POSE_INDEX.LEFT_HIP,
      FULL_POSE_INDEX.LEFT_KNEE,
      FULL_POSE_INDEX.LEFT_ANKLE,
      imageAspectRatio,
    );
    const rightKnee = computeAngleAtJoint(
      frame,
      FULL_POSE_INDEX.RIGHT_HIP,
      FULL_POSE_INDEX.RIGHT_KNEE,
      FULL_POSE_INDEX.RIGHT_ANKLE,
      imageAspectRatio,
    );

    if (leftKnee === null || rightKnee === null) {
      this.handleTrackingLoss(frame.timestampMs);
      return;
    }

    const rawMinKnee = Math.min(leftKnee, rightKnee);
    this.smoothedMinKneeDeg = emaSmooth(this.smoothedMinKneeDeg, rawMinKnee, 0.35);
    const minKnee = this.smoothedMinKneeDeg ?? rawMinKnee;

    // Optional upright torso inclination check
    const sh = midpoint3(
      getJointPoint(frame, FULL_POSE_INDEX.LEFT_SHOULDER, imageAspectRatio),
      getJointPoint(frame, FULL_POSE_INDEX.RIGHT_SHOULDER, imageAspectRatio),
    );
    const hp = midpoint3(
      getJointPoint(frame, FULL_POSE_INDEX.LEFT_HIP, imageAspectRatio),
      getJointPoint(frame, FULL_POSE_INDEX.RIGHT_HIP, imageAspectRatio),
    );
    let torsoDeg: number | null = null;
    if (sh && hp) {
      const len = Math.hypot(sh.x - hp.x, sh.y - hp.y, sh.z - hp.z);
      if (len > 1e-5) {
        torsoDeg =
          Math.round(((Math.acos(Math.max(-1, Math.min(1, -(sh.y - hp.y) / len))) * 180) / Math.PI) * 10) /
          10;
      }
    }

    this.currentMeasurements = {
      leftKneeAngleDeg: Math.round(leftKnee * 10) / 10,
      rightKneeAngleDeg: Math.round(rightKnee * 10) / 10,
      smoothedMinKneeAngleDeg: Math.round(minKnee * 10) / 10,
      torsoInclinationDeg: torsoDeg,
      leftReps: this.leftReps,
      rightReps: this.rightReps,
      activeSide: this.activeSideInRep,
    };

    if (torsoDeg !== null && torsoDeg > 35) {
      this.pushCandidate(
        'torso_alignment',
        'Keep torso upright as you lunge forward.',
        'warning',
        torsoDeg,
        frame.timestampMs,
      );
    }

    if (this.movementState === 'idle' || this.movementState === 'tracking_lost') {
      this.movementState =
        minKnee >= LUNGE_THRESHOLDS.STANDING_ANGLE_DEG ? 'standing' : 'ready';
      return;
    }

    if (this.movementState === 'ready' && minKnee >= LUNGE_THRESHOLDS.STANDING_ANGLE_DEG) {
      this.movementState = 'standing';
      return;
    }

    if (this.movementState === 'standing') {
      if (minKnee < LUNGE_THRESHOLDS.DESCEND_ENTER_DEG) {
        this.movementState = 'descending';
        this.repStartMs = frame.timestampMs;
        this.reachedLowered = false;
        this.minKneeInRep = minKnee;
        this.activeSideInRep =
          Math.abs(leftKnee - rightKnee) >= 8
            ? leftKnee < rightKnee
              ? 'left'
              : 'right'
            : 'ambiguous';
      }
      return;
    }

    this.minKneeInRep = Math.min(this.minKneeInRep, minKnee);
    if (Math.abs(leftKnee - rightKnee) >= 8) {
      this.activeSideInRep = leftKnee < rightKnee ? 'left' : 'right';
    }

    if (this.movementState === 'descending') {
      if (minKnee <= LUNGE_THRESHOLDS.LOWERED_ANGLE_DEG) {
        this.movementState = 'lowered';
        this.reachedLowered = true;
      } else if (minKnee >= LUNGE_THRESHOLDS.STANDING_ANGLE_DEG) {
        this.recordIncompleteRep(frame.timestampMs, 'Returned before reaching lunge depth.');
        this.movementState = 'standing';
        this.repStartMs = null;
      }
      return;
    }

    if (this.movementState === 'lowered') {
      if (minKnee > LUNGE_THRESHOLDS.ASCEND_EXIT_DEG) {
        this.movementState = 'ascending';
      }
      return;
    }

    if (this.movementState === 'ascending') {
      if (minKnee >= LUNGE_THRESHOLDS.STANDING_ANGLE_DEG) {
        const durationMs =
          this.repStartMs !== null ? frame.timestampMs - this.repStartMs : 0;
        if (this.reachedLowered && durationMs >= LUNGE_THRESHOLDS.MIN_REP_DURATION_MS) {
          if (this.activeSideInRep === 'left') this.leftReps += 1;
          if (this.activeSideInRep === 'right') this.rightReps += 1;
          this.recordValidRep(durationMs, frame.timestampMs, {
            side: this.activeSideInRep,
            minKneeAngleDeg: Math.round(this.minKneeInRep * 10) / 10,
            leftReps: this.leftReps,
            rightReps: this.rightReps,
          });
        } else {
          this.recordIncompleteRep(frame.timestampMs, 'Incomplete lunge cycle.');
        }
        this.movementState = 'standing';
        this.reachedLowered = false;
        this.repStartMs = null;
      }
    }
  }
}

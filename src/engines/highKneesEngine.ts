import type { PoseFrame } from '../types/contracts.js';
import {
  BaseExerciseEngine,
  computeTorsoScaleSafe,
  emaSmooth,
  FULL_POSE_INDEX,
  getImageJointPoint,
} from './exerciseEngineUtils.js';

/**
 * Engineering heuristic thresholds for High Knees tracking:
 * - Knee elevation rel hip = (hipY - kneeY) / torsoScale
 * - Raised threshold >= -0.15 (knee approaches hip level)
 * - Neutral return <= -0.45 before next lift on that leg can count
 */
export const HIGH_KNEES_THRESHOLDS = {
  RAISED_LIFT_NORM: -0.15,
  NEUTRAL_LIFT_NORM: -0.45,
  MIN_REP_GAP_MS: 220,
} as const;

export class HighKneesEngine extends BaseExerciseEngine {
  readonly exerciseId = 'high_knees' as const;
  readonly measurementType = 'repetitions' as const;

  private smoothedLeftLift: number | null = null;
  private smoothedRightLift: number | null = null;
  private leftPhase: 'neutral' | 'raised' = 'neutral';
  private rightPhase: 'neutral' | 'raised' = 'neutral';
  private leftStartMs: number | null = null;
  private rightStartMs: number | null = null;
  private leftReps = 0;
  private rightReps = 0;
  private lastLiftEventMs: number | null = null;

  protected resetExerciseState(): void {
    this.smoothedLeftLift = null;
    this.smoothedRightLift = null;
    this.leftPhase = 'neutral';
    this.rightPhase = 'neutral';
    this.leftStartMs = null;
    this.rightStartMs = null;
    this.leftReps = 0;
    this.rightReps = 0;
    this.lastLiftEventMs = null;
  }

  protected override onPauseOrTrackingLost(): void {
    this.leftPhase = 'neutral';
    this.rightPhase = 'neutral';
  }

  protected evaluateFrame(frame: PoseFrame, imageAspectRatio: number): void {
    const scale = computeTorsoScaleSafe(frame, imageAspectRatio);
    const lh = getImageJointPoint(frame, FULL_POSE_INDEX.LEFT_HIP, imageAspectRatio);
    const rh = getImageJointPoint(frame, FULL_POSE_INDEX.RIGHT_HIP, imageAspectRatio);
    const lk = getImageJointPoint(frame, FULL_POSE_INDEX.LEFT_KNEE, imageAspectRatio);
    const rk = getImageJointPoint(frame, FULL_POSE_INDEX.RIGHT_KNEE, imageAspectRatio);

    if (scale === null || !lh || !rh || !lk || !rk) {
      this.handleTrackingLoss(frame.timestampMs);
      return;
    }

    this.smoothedLeftLift = emaSmooth(this.smoothedLeftLift, (lh.y - lk.y) / scale, 0.5);
    this.smoothedRightLift = emaSmooth(this.smoothedRightLift, (rh.y - rk.y) / scale, 0.5);

    const leftLift = this.smoothedLeftLift ?? 0;
    const rightLift = this.smoothedRightLift ?? 0;

    if (this.leftPhase === 'neutral') {
      if (leftLift >= HIGH_KNEES_THRESHOLDS.RAISED_LIFT_NORM) {
        this.leftPhase = 'raised';
        this.leftStartMs = frame.timestampMs;
      }
    } else if (leftLift <= HIGH_KNEES_THRESHOLDS.NEUTRAL_LIFT_NORM) {
      const dur = this.leftStartMs !== null ? frame.timestampMs - this.leftStartMs : 300;
      if (
        this.lastLiftEventMs === null ||
        frame.timestampMs - this.lastLiftEventMs >= HIGH_KNEES_THRESHOLDS.MIN_REP_GAP_MS
      ) {
        this.leftReps += 1;
        this.lastLiftEventMs = frame.timestampMs;
        this.recordValidRep(dur, frame.timestampMs, {
          side: 'left',
          peakKneeLiftNorm: Math.round(leftLift * 100) / 100,
          leftReps: this.leftReps,
          rightReps: this.rightReps,
        });
      }
      this.leftPhase = 'neutral';
      this.leftStartMs = null;
    }

    if (this.rightPhase === 'neutral') {
      if (rightLift >= HIGH_KNEES_THRESHOLDS.RAISED_LIFT_NORM) {
        this.rightPhase = 'raised';
        this.rightStartMs = frame.timestampMs;
      }
    } else if (rightLift <= HIGH_KNEES_THRESHOLDS.NEUTRAL_LIFT_NORM) {
      const dur = this.rightStartMs !== null ? frame.timestampMs - this.rightStartMs : 300;
      if (
        this.lastLiftEventMs === null ||
        frame.timestampMs - this.lastLiftEventMs >= HIGH_KNEES_THRESHOLDS.MIN_REP_GAP_MS
      ) {
        this.rightReps += 1;
        this.lastLiftEventMs = frame.timestampMs;
        this.recordValidRep(dur, frame.timestampMs, {
          side: 'right',
          peakKneeLiftNorm: Math.round(rightLift * 100) / 100,
          leftReps: this.leftReps,
          rightReps: this.rightReps,
        });
      }
      this.rightPhase = 'neutral';
      this.rightStartMs = null;
    }

    this.movementState =
      this.leftPhase === 'raised' || this.rightPhase === 'raised' ? 'knee_drive' : 'ready';

    this.currentMeasurements = {
      leftKneeLiftNorm: Math.round(leftLift * 100) / 100,
      rightKneeLiftNorm: Math.round(rightLift * 100) / 100,
      leftReps: this.leftReps,
      rightReps: this.rightReps,
    };
  }
}

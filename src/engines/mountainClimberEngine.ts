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
 * Engineering heuristic thresholds for Mountain Climber tracking:
 * - Plank torso posture required: torso inclination from upright vertical >= 50°
 * - Knee drive: shoulder-hip-knee angle <= 105°
 * - Extended return: shoulder-hip-knee angle >= 145°
 */
export const MOUNTAIN_CLIMBER_THRESHOLDS = {
  MIN_TORSO_HORIZONTAL_DEG: 50,
  DRIVEN_HIP_ANGLE_DEG: 105,
  EXTENDED_HIP_ANGLE_DEG: 145,
  MIN_REP_GAP_MS: 220,
} as const;

export class MountainClimberEngine extends BaseExerciseEngine {
  readonly exerciseId = 'mountain_climber' as const;
  readonly measurementType = 'repetitions' as const;

  private smoothedLeftHip: number | null = null;
  private smoothedRightHip: number | null = null;
  private leftDriven = false;
  private rightDriven = false;
  private leftStartMs: number | null = null;
  private rightStartMs: number | null = null;
  private leftReps = 0;
  private rightReps = 0;
  private lastDriveMs: number | null = null;

  protected resetExerciseState(): void {
    this.smoothedLeftHip = null;
    this.smoothedRightHip = null;
    this.leftDriven = false;
    this.rightDriven = false;
    this.leftStartMs = null;
    this.rightStartMs = null;
    this.leftReps = 0;
    this.rightReps = 0;
    this.lastDriveMs = null;
  }

  protected override onPauseOrTrackingLost(): void {
    this.leftDriven = false;
    this.rightDriven = false;
  }

  protected evaluateFrame(frame: PoseFrame, imageAspectRatio: number): void {
    const sh = midpoint3(
      getJointPoint(frame, FULL_POSE_INDEX.LEFT_SHOULDER, imageAspectRatio),
      getJointPoint(frame, FULL_POSE_INDEX.RIGHT_SHOULDER, imageAspectRatio),
    );
    const hp = midpoint3(
      getJointPoint(frame, FULL_POSE_INDEX.LEFT_HIP, imageAspectRatio),
      getJointPoint(frame, FULL_POSE_INDEX.RIGHT_HIP, imageAspectRatio),
    );
    const leftHipAngle = computeAngleAtJoint(
      frame,
      FULL_POSE_INDEX.LEFT_SHOULDER,
      FULL_POSE_INDEX.LEFT_HIP,
      FULL_POSE_INDEX.LEFT_KNEE,
      imageAspectRatio,
    );
    const rightHipAngle = computeAngleAtJoint(
      frame,
      FULL_POSE_INDEX.RIGHT_SHOULDER,
      FULL_POSE_INDEX.RIGHT_HIP,
      FULL_POSE_INDEX.RIGHT_KNEE,
      imageAspectRatio,
    );

    if (!sh || !hp || leftHipAngle === null || rightHipAngle === null) {
      this.handleTrackingLoss(frame.timestampMs);
      return;
    }

    const vLen = Math.hypot(sh.x - hp.x, sh.y - hp.y, sh.z - hp.z);
    const torsoIncDeg =
      vLen > 1e-5
        ? Math.round(((Math.acos(Math.max(-1, Math.min(1, -(sh.y - hp.y) / vLen))) * 180) / Math.PI) * 10) /
          10
        : null;

    this.smoothedLeftHip = emaSmooth(this.smoothedLeftHip, leftHipAngle, 0.45);
    this.smoothedRightHip = emaSmooth(this.smoothedRightHip, rightHipAngle, 0.45);
    const lHip = this.smoothedLeftHip ?? leftHipAngle;
    const rHip = this.smoothedRightHip ?? rightHipAngle;

    this.currentMeasurements = {
      torsoInclinationDeg: torsoIncDeg,
      leftHipAngleDeg: Math.round(lHip * 10) / 10,
      rightHipAngleDeg: Math.round(rHip * 10) / 10,
      leftReps: this.leftReps,
      rightReps: this.rightReps,
    };

    if (torsoIncDeg === null || torsoIncDeg < MOUNTAIN_CLIMBER_THRESHOLDS.MIN_TORSO_HORIZONTAL_DEG) {
      this.movementState = 'ready';
      this.pushCandidate(
        'torso_alignment',
        'Assume a level plank torso position before driving knees.',
        'warning',
        torsoIncDeg,
        frame.timestampMs,
      );
      return;
    }

    if (!this.leftDriven) {
      if (lHip <= MOUNTAIN_CLIMBER_THRESHOLDS.DRIVEN_HIP_ANGLE_DEG) {
        this.leftDriven = true;
        this.leftStartMs = frame.timestampMs;
      }
    } else if (lHip >= MOUNTAIN_CLIMBER_THRESHOLDS.EXTENDED_HIP_ANGLE_DEG) {
      const dur = this.leftStartMs !== null ? frame.timestampMs - this.leftStartMs : 300;
      if (
        this.lastDriveMs === null ||
        frame.timestampMs - this.lastDriveMs >= MOUNTAIN_CLIMBER_THRESHOLDS.MIN_REP_GAP_MS
      ) {
        this.leftReps += 1;
        this.lastDriveMs = frame.timestampMs;
        this.recordValidRep(dur, frame.timestampMs, {
          side: 'left',
          minHipAngleDeg: Math.round(lHip * 10) / 10,
          leftReps: this.leftReps,
          rightReps: this.rightReps,
        });
      }
      this.leftDriven = false;
      this.leftStartMs = null;
    }

    if (!this.rightDriven) {
      if (rHip <= MOUNTAIN_CLIMBER_THRESHOLDS.DRIVEN_HIP_ANGLE_DEG) {
        this.rightDriven = true;
        this.rightStartMs = frame.timestampMs;
      }
    } else if (rHip >= MOUNTAIN_CLIMBER_THRESHOLDS.EXTENDED_HIP_ANGLE_DEG) {
      const dur = this.rightStartMs !== null ? frame.timestampMs - this.rightStartMs : 300;
      if (
        this.lastDriveMs === null ||
        frame.timestampMs - this.lastDriveMs >= MOUNTAIN_CLIMBER_THRESHOLDS.MIN_REP_GAP_MS
      ) {
        this.rightReps += 1;
        this.lastDriveMs = frame.timestampMs;
        this.recordValidRep(dur, frame.timestampMs, {
          side: 'right',
          minHipAngleDeg: Math.round(rHip * 10) / 10,
          leftReps: this.leftReps,
          rightReps: this.rightReps,
        });
      }
      this.rightDriven = false;
      this.rightStartMs = null;
    }

    this.movementState = this.leftDriven || this.rightDriven ? 'knee_drive' : 'plank_ready';
  }
}

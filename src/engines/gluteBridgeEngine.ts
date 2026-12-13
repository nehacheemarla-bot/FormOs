import type { PoseFrame } from '../types/contracts.js';
import {
  BaseExerciseEngine,
  computeAngleAtJoint,
  emaSmooth,
  FULL_POSE_INDEX,
  meanFinite,
} from './exerciseEngineUtils.js';

/**
 * Engineering heuristic thresholds for Glute Bridge tracking:
 * Uses shoulder-hip-knee hip extension angle.
 * - Lowered floor rest <= 125°
 * - Lifting enter > 134°
 * - Full elevated bridge >= 158°
 * - Lowering exit < 148°
 */
export const GLUTE_BRIDGE_THRESHOLDS = {
  LOWERED_HIP_ANGLE_DEG: 125,
  LIFT_ENTER_DEG: 134,
  ELEVATED_BRIDGE_DEG: 158,
  LOWER_EXIT_DEG: 148,
  MIN_REP_DURATION_MS: 500,
} as const;

export class GluteBridgeEngine extends BaseExerciseEngine {
  readonly exerciseId = 'glute_bridge' as const;
  readonly measurementType = 'repetitions' as const;

  private smoothedHipAngle: number | null = null;
  private reachedTop = false;
  private repStartMs: number | null = null;
  private maxHipExtensionInRep = 0;

  protected resetExerciseState(): void {
    this.smoothedHipAngle = null;
    this.reachedTop = false;
    this.repStartMs = null;
    this.maxHipExtensionInRep = 0;
  }

  protected override onPauseOrTrackingLost(): void {
    this.reachedTop = false;
    this.repStartMs = null;
  }

  protected evaluateFrame(frame: PoseFrame, imageAspectRatio: number): void {
    const leftHip = computeAngleAtJoint(
      frame,
      FULL_POSE_INDEX.LEFT_SHOULDER,
      FULL_POSE_INDEX.LEFT_HIP,
      FULL_POSE_INDEX.LEFT_KNEE,
      imageAspectRatio,
    );
    const rightHip = computeAngleAtJoint(
      frame,
      FULL_POSE_INDEX.RIGHT_SHOULDER,
      FULL_POSE_INDEX.RIGHT_HIP,
      FULL_POSE_INDEX.RIGHT_KNEE,
      imageAspectRatio,
    );
    const rawHip = meanFinite([leftHip, rightHip]);
    if (rawHip === null) {
      this.handleTrackingLoss(frame.timestampMs);
      return;
    }

    this.smoothedHipAngle = emaSmooth(this.smoothedHipAngle, rawHip, 0.35);
    const hip = this.smoothedHipAngle ?? rawHip;

    this.currentMeasurements = {
      hipExtensionAngleDeg: Math.round(hip * 10) / 10,
      leftHipAngleDeg: leftHip !== null ? Math.round(leftHip * 10) / 10 : null,
      rightHipAngleDeg: rightHip !== null ? Math.round(rightHip * 10) / 10 : null,
    };

    if (this.movementState === 'idle' || this.movementState === 'tracking_lost') {
      this.movementState =
        hip <= GLUTE_BRIDGE_THRESHOLDS.LOWERED_HIP_ANGLE_DEG ? 'lowered' : 'ready';
      return;
    }

    if (this.movementState === 'ready' && hip <= GLUTE_BRIDGE_THRESHOLDS.LOWERED_HIP_ANGLE_DEG) {
      this.movementState = 'lowered';
      return;
    }

    if (this.movementState === 'lowered') {
      if (hip > GLUTE_BRIDGE_THRESHOLDS.LIFT_ENTER_DEG) {
        this.movementState = 'lifting';
        this.repStartMs = frame.timestampMs;
        this.reachedTop = false;
        this.maxHipExtensionInRep = hip;
      }
      return;
    }

    this.maxHipExtensionInRep = Math.max(this.maxHipExtensionInRep, hip);

    if (this.movementState === 'lifting') {
      if (hip >= GLUTE_BRIDGE_THRESHOLDS.ELEVATED_BRIDGE_DEG) {
        this.movementState = 'elevated';
        this.reachedTop = true;
      } else if (hip <= GLUTE_BRIDGE_THRESHOLDS.LOWERED_HIP_ANGLE_DEG) {
        this.recordIncompleteRep(frame.timestampMs, 'Hips lowered before full bridge extension.');
        this.pushCandidate(
          'hip_extension',
          'Press hips higher until thighs and torso align cleanly.',
          'warning',
          Math.round(this.maxHipExtensionInRep),
          frame.timestampMs,
        );
        this.movementState = 'lowered';
        this.repStartMs = null;
      }
      return;
    }

    if (this.movementState === 'elevated') {
      if (hip < GLUTE_BRIDGE_THRESHOLDS.LOWER_EXIT_DEG) {
        this.movementState = 'lowering';
      }
      return;
    }

    if (this.movementState === 'lowering') {
      if (hip <= GLUTE_BRIDGE_THRESHOLDS.LOWERED_HIP_ANGLE_DEG) {
        const dur = this.repStartMs !== null ? frame.timestampMs - this.repStartMs : 0;
        if (this.reachedTop && dur >= GLUTE_BRIDGE_THRESHOLDS.MIN_REP_DURATION_MS) {
          this.recordValidRep(dur, frame.timestampMs, {
            maxHipExtensionAngleDeg: Math.round(this.maxHipExtensionInRep * 10) / 10,
          });
        } else {
          this.recordIncompleteRep(frame.timestampMs, 'Incomplete glute bridge extension.');
        }
        this.movementState = 'lowered';
        this.reachedTop = false;
        this.repStartMs = null;
      }
    }
  }
}

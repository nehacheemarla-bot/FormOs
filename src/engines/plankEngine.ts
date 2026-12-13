import type { PoseFrame } from '../types/contracts.js';
import {
  BaseExerciseEngine,
  computeAngleAtJoint,
  computeBodyLineDeviationDeg,
  FULL_POSE_INDEX,
  getJointPoint,
  meanFinite,
  midpoint3,
} from './exerciseEngineUtils.js';

/**
 * Engineering heuristic thresholds for Forearm Plank timed-hold tracking:
 * - Torso horizontal inclination from upright vertical >= 55°
 * - Shoulder-hip-ankle line deviation <= 25°
 * - Forearm elbow bend between 50° and 130°
 * Accumulates holdDurationMs strictly during aligned tracked frames.
 */
export const PLANK_THRESHOLDS = {
  MIN_TORSO_HORIZONTAL_DEG: 55,
  MAX_ALIGNMENT_DEVIATION_DEG: 25,
  MIN_ELBOW_DEG: 50,
  MAX_ELBOW_DEG: 130,
  MAX_FRAME_STEP_MS: 500,
} as const;

export class PlankEngine extends BaseExerciseEngine {
  readonly exerciseId = 'forearm_plank' as const;
  readonly measurementType = 'timed_hold' as const;

  private lastValidHoldTimestampMs: number | null = null;

  protected resetExerciseState(): void {
    this.lastValidHoldTimestampMs = null;
  }

  protected override onPauseOrTrackingLost(): void {
    this.lastValidHoldTimestampMs = null;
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
    const alignmentDev = computeBodyLineDeviationDeg(frame, imageAspectRatio);
    const leftElbow = computeAngleAtJoint(
      frame,
      FULL_POSE_INDEX.LEFT_SHOULDER,
      FULL_POSE_INDEX.LEFT_ELBOW,
      FULL_POSE_INDEX.LEFT_WRIST,
      imageAspectRatio,
    );
    const rightElbow = computeAngleAtJoint(
      frame,
      FULL_POSE_INDEX.RIGHT_SHOULDER,
      FULL_POSE_INDEX.RIGHT_ELBOW,
      FULL_POSE_INDEX.RIGHT_WRIST,
      imageAspectRatio,
    );
    const elbowDeg = meanFinite([leftElbow, rightElbow]);

    if (!sh || !hp || alignmentDev === null) {
      this.handleTrackingLoss(frame.timestampMs);
      return;
    }

    const vLen = Math.hypot(sh.x - hp.x, sh.y - hp.y, sh.z - hp.z);
    const torsoIncDeg =
      vLen > 1e-5
        ? Math.round(((Math.acos(Math.max(-1, Math.min(1, -(sh.y - hp.y) / vLen))) * 180) / Math.PI) * 10) /
          10
        : null;

    const isHorizontal =
      torsoIncDeg !== null && torsoIncDeg >= PLANK_THRESHOLDS.MIN_TORSO_HORIZONTAL_DEG;
    const isLineAligned = alignmentDev <= PLANK_THRESHOLDS.MAX_ALIGNMENT_DEVIATION_DEG;
    const isElbowPlank =
      elbowDeg === null ||
      (elbowDeg >= PLANK_THRESHOLDS.MIN_ELBOW_DEG &&
        elbowDeg <= PLANK_THRESHOLDS.MAX_ELBOW_DEG);

    this.currentMeasurements = {
      torsoInclinationDeg: torsoIncDeg,
      bodyAlignmentDeviationDeg: alignmentDev,
      elbowAngleDeg: elbowDeg !== null ? Math.round(elbowDeg * 10) / 10 : null,
      holdSeconds: Math.round((this.holdDurationMs / 1000) * 10) / 10,
    };

    if (!isHorizontal) {
      this.movementState = 'ready';
      this.lastValidHoldTimestampMs = null;
      return;
    }

    if (!isLineAligned || !isElbowPlank) {
      this.movementState = 'alignment_deviation';
      this.lastValidHoldTimestampMs = null;
      this.pushCandidate(
        'hip_alignment',
        'Level your hips in line with shoulders and ankles to resume hold timer.',
        'warning',
        alignmentDev,
        frame.timestampMs,
      );
      return;
    }

    if (this.lastValidHoldTimestampMs !== null) {
      const dt = Math.min(
        PLANK_THRESHOLDS.MAX_FRAME_STEP_MS,
        Math.max(0, frame.timestampMs - this.lastValidHoldTimestampMs),
      );
      this.holdDurationMs += dt;
    }
    this.lastValidHoldTimestampMs = frame.timestampMs;
    this.movementState = 'valid_hold';
    this.currentMeasurements.holdSeconds = Math.round((this.holdDurationMs / 1000) * 10) / 10;
  }
}

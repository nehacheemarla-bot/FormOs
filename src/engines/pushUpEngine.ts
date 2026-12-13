import type { PoseFrame } from '../types/contracts.js';
import {
  BaseExerciseEngine,
  computeAngleAtJoint,
  computeBodyLineDeviationDeg,
  emaSmooth,
  FULL_POSE_INDEX,
  meanFinite,
} from './exerciseEngineUtils.js';

/**
 * Engineering heuristic thresholds for Push-Up tracking (not medical criteria):
 * - Extended elbow angle >= 150°
 * - Descending hysteresis < 140°
 * - Bottom flexion threshold <= 105°
 * - Ascending hysteresis > 115°
 * - Minimum valid rep cycle >= 500ms
 * - Max shoulder-hip-ankle alignment deviation <= 25°
 */
export const PUSH_UP_THRESHOLDS = {
  EXTENDED_ANGLE_DEG: 150,
  DESCEND_ENTER_DEG: 140,
  BOTTOM_ANGLE_DEG: 105,
  ASCEND_EXIT_DEG: 115,
  MIN_REP_DURATION_MS: 500,
  MAX_ALIGNMENT_DEVIATION_DEG: 25,
} as const;

export class PushUpEngine extends BaseExerciseEngine {
  readonly exerciseId = 'push_up' as const;
  readonly measurementType = 'repetitions' as const;

  private smoothedElbowDeg: number | null = null;
  private reachedBottom = false;
  private repStartMs: number | null = null;
  private minElbowDegInRep = 180;
  private maxAlignmentDevInRep = 0;

  protected resetExerciseState(): void {
    this.smoothedElbowDeg = null;
    this.reachedBottom = false;
    this.repStartMs = null;
    this.minElbowDegInRep = 180;
    this.maxAlignmentDevInRep = 0;
  }

  protected override onPauseOrTrackingLost(): void {
    this.reachedBottom = false;
    this.repStartMs = null;
    this.minElbowDegInRep = 180;
  }

  protected evaluateFrame(frame: PoseFrame, imageAspectRatio: number): void {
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
    const rawElbow = meanFinite([leftElbow, rightElbow]);
    const alignmentDev = computeBodyLineDeviationDeg(frame, imageAspectRatio);

    if (rawElbow === null) {
      this.handleTrackingLoss(frame.timestampMs);
      return;
    }

    this.smoothedElbowDeg = emaSmooth(this.smoothedElbowDeg, rawElbow, 0.38);
    const elbow = this.smoothedElbowDeg ?? rawElbow;

    this.currentMeasurements = {
      elbowAngleDeg: Math.round(elbow * 10) / 10,
      leftElbowAngleDeg: leftElbow !== null ? Math.round(leftElbow * 10) / 10 : null,
      rightElbowAngleDeg: rightElbow !== null ? Math.round(rightElbow * 10) / 10 : null,
      bodyAlignmentDeviationDeg: alignmentDev,
    };

    if (alignmentDev !== null && alignmentDev > PUSH_UP_THRESHOLDS.MAX_ALIGNMENT_DEVIATION_DEG) {
      this.maxAlignmentDevInRep = Math.max(this.maxAlignmentDevInRep, alignmentDev);
      this.pushCandidate(
        'body_alignment',
        'Keep torso and hips aligned without sagging.',
        'warning',
        alignmentDev,
        frame.timestampMs,
      );
    }

    if (this.movementState === 'idle' || this.movementState === 'tracking_lost') {
      if (elbow >= PUSH_UP_THRESHOLDS.EXTENDED_ANGLE_DEG) {
        this.movementState = 'extended';
      } else {
        this.movementState = 'ready';
      }
      return;
    }

    if (this.movementState === 'ready' && elbow >= PUSH_UP_THRESHOLDS.EXTENDED_ANGLE_DEG) {
      this.movementState = 'extended';
      return;
    }

    if (this.movementState === 'extended') {
      if (elbow < PUSH_UP_THRESHOLDS.DESCEND_ENTER_DEG) {
        this.movementState = 'descending';
        this.repStartMs = frame.timestampMs;
        this.reachedBottom = false;
        this.minElbowDegInRep = elbow;
        this.maxAlignmentDevInRep = alignmentDev ?? 0;
      }
      return;
    }

    this.minElbowDegInRep = Math.min(this.minElbowDegInRep, elbow);
    if (alignmentDev !== null) {
      this.maxAlignmentDevInRep = Math.max(this.maxAlignmentDevInRep, alignmentDev);
    }

    if (this.movementState === 'descending') {
      if (elbow <= PUSH_UP_THRESHOLDS.BOTTOM_ANGLE_DEG) {
        this.movementState = 'bottom';
        this.reachedBottom = true;
      } else if (elbow >= PUSH_UP_THRESHOLDS.EXTENDED_ANGLE_DEG) {
        this.recordIncompleteRep(frame.timestampMs, 'Returned before reaching push-up depth.');
        this.pushCandidate(
          'incomplete_repetition',
          'Lower chest further before pressing back up.',
          'warning',
          Math.round(this.minElbowDegInRep),
          frame.timestampMs,
        );
        this.movementState = 'extended';
        this.repStartMs = null;
      }
      return;
    }

    if (this.movementState === 'bottom') {
      if (elbow > PUSH_UP_THRESHOLDS.ASCEND_EXIT_DEG) {
        this.movementState = 'ascending';
      }
      return;
    }

    if (this.movementState === 'ascending') {
      if (elbow >= PUSH_UP_THRESHOLDS.EXTENDED_ANGLE_DEG) {
        const durationMs =
          this.repStartMs !== null ? frame.timestampMs - this.repStartMs : 0;
        if (this.reachedBottom && durationMs >= PUSH_UP_THRESHOLDS.MIN_REP_DURATION_MS) {
          this.recordValidRep(durationMs, frame.timestampMs, {
            minElbowAngleDeg: Math.round(this.minElbowDegInRep * 10) / 10,
            maxAlignmentDeviationDeg: Math.round(this.maxAlignmentDevInRep * 10) / 10,
          });
        } else {
          this.recordIncompleteRep(frame.timestampMs, 'Push-up cycle too fast or shallow.');
        }
        this.movementState = 'extended';
        this.reachedBottom = false;
        this.repStartMs = null;
      }
    }
  }
}

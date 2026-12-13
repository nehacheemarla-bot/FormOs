import type { PoseFrame } from '../types/contracts.js';
import {
  BaseExerciseEngine,
  computeAngleAtJoint,
  emaSmooth,
  FULL_POSE_INDEX,
  meanFinite,
} from './exerciseEngineUtils.js';

/**
 * Engineering heuristic thresholds for Crunch tracking:
 * Uses strictly torso flexion (shoulder-hip-knee hip angle), ignoring nose/head coordinates
 * so isolated head nodding never registers as a repetition.
 * - Extended supine baseline >= 115°
 * - Crunch enter < 105°
 * - Peak torso flexion <= 82°
 * - Release exit > 92°
 */
export const CRUNCH_THRESHOLDS = {
  RESTING_HIP_ANGLE_DEG: 115,
  FLEX_ENTER_DEG: 105,
  PEAK_CRUNCH_DEG: 82,
  RELEASE_EXIT_DEG: 92,
  MIN_REP_DURATION_MS: 450,
} as const;

export class CrunchEngine extends BaseExerciseEngine {
  readonly exerciseId = 'crunch' as const;
  readonly measurementType = 'repetitions' as const;

  private smoothedHipAngle: number | null = null;
  private reachedPeak = false;
  private repStartMs: number | null = null;
  private minHipAngleInRep = 180;

  protected resetExerciseState(): void {
    this.smoothedHipAngle = null;
    this.reachedPeak = false;
    this.repStartMs = null;
    this.minHipAngleInRep = 180;
  }

  protected override onPauseOrTrackingLost(): void {
    this.reachedPeak = false;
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
      hipFlexionAngleDeg: Math.round(hip * 10) / 10,
      leftHipAngleDeg: leftHip !== null ? Math.round(leftHip * 10) / 10 : null,
      rightHipAngleDeg: rightHip !== null ? Math.round(rightHip * 10) / 10 : null,
    };

    if (this.movementState === 'idle' || this.movementState === 'tracking_lost') {
      this.movementState =
        hip >= CRUNCH_THRESHOLDS.RESTING_HIP_ANGLE_DEG ? 'resting_supine' : 'ready';
      return;
    }

    if (this.movementState === 'ready' && hip >= CRUNCH_THRESHOLDS.RESTING_HIP_ANGLE_DEG) {
      this.movementState = 'resting_supine';
      return;
    }

    if (this.movementState === 'resting_supine') {
      if (hip < CRUNCH_THRESHOLDS.FLEX_ENTER_DEG) {
        this.movementState = 'flexing';
        this.repStartMs = frame.timestampMs;
        this.reachedPeak = false;
        this.minHipAngleInRep = hip;
      }
      return;
    }

    this.minHipAngleInRep = Math.min(this.minHipAngleInRep, hip);

    if (this.movementState === 'flexing') {
      if (hip <= CRUNCH_THRESHOLDS.PEAK_CRUNCH_DEG) {
        this.movementState = 'peak_crunch';
        this.reachedPeak = true;
      } else if (hip >= CRUNCH_THRESHOLDS.RESTING_HIP_ANGLE_DEG) {
        this.recordIncompleteRep(frame.timestampMs, 'Lowered torso before reaching full crunch flexion.');
        this.pushCandidate(
          'incomplete_repetition',
          'Curl upper torso smoothly using your core until shoulders lift clear.',
          'warning',
          Math.round(this.minHipAngleInRep),
          frame.timestampMs,
        );
        this.movementState = 'resting_supine';
        this.repStartMs = null;
      }
      return;
    }

    if (this.movementState === 'peak_crunch') {
      if (hip > CRUNCH_THRESHOLDS.RELEASE_EXIT_DEG) {
        this.movementState = 'lowering';
      }
      return;
    }

    if (this.movementState === 'lowering') {
      if (hip >= CRUNCH_THRESHOLDS.RESTING_HIP_ANGLE_DEG) {
        const dur = this.repStartMs !== null ? frame.timestampMs - this.repStartMs : 0;
        if (this.reachedPeak && dur >= CRUNCH_THRESHOLDS.MIN_REP_DURATION_MS) {
          this.recordValidRep(dur, frame.timestampMs, {
            minHipFlexionAngleDeg: Math.round(this.minHipAngleInRep * 10) / 10,
          });
        } else {
          this.recordIncompleteRep(frame.timestampMs, 'Incomplete crunch duration or range.');
        }
        this.movementState = 'resting_supine';
        this.reachedPeak = false;
        this.repStartMs = null;
      }
    }
  }
}

import type { PoseFrame } from '../types/contracts.js';
import {
  BaseExerciseEngine,
  computeTorsoScaleSafe,
  emaSmooth,
  FULL_POSE_INDEX,
  getImageJointPoint,
  isLandmarkVisible,
  meanFinite,
} from './exerciseEngineUtils.js';

/**
 * Engineering heuristic thresholds for Calf Raise tracking:
 * Explicitly verifies ankle, heel (29/30), and foot_index (31/32) visibility >= 0.45.
 * Never fabricates heel lift when feet are clipped out of frame.
 * Normalized heel elevation relative to standing baseline: (footIndexY - heelY) / torsoScale
 * - Raised threshold delta >= +0.025 normalized torso units
 * - Returned heel baseline delta <= +0.008
 */
export const CALF_RAISE_THRESHOLDS = {
  MIN_FOOT_VISIBILITY: 0.45,
  RAISE_ENTER_DELTA: 0.015,
  PEAK_RAISE_DELTA: 0.025,
  LOWER_RETURN_DELTA: 0.008,
  MIN_REP_DURATION_MS: 350,
} as const;

export class CalfRaiseEngine extends BaseExerciseEngine {
  readonly exerciseId = 'calf_raise' as const;
  readonly measurementType = 'repetitions' as const;

  private baselineHeelMetric: number | null = null;
  private smoothedHeelDelta: number | null = null;
  private reachedPeak = false;
  private repStartMs: number | null = null;
  private maxLiftDelta = 0;

  protected resetExerciseState(): void {
    this.baselineHeelMetric = null;
    this.smoothedHeelDelta = null;
    this.reachedPeak = false;
    this.repStartMs = null;
    this.maxLiftDelta = 0;
  }

  protected override onPauseOrTrackingLost(): void {
    this.reachedPeak = false;
    this.repStartMs = null;
  }

  protected evaluateFrame(frame: PoseFrame, imageAspectRatio: number): void {
    const minVis = CALF_RAISE_THRESHOLDS.MIN_FOOT_VISIBILITY;
    const leftVisible =
      isLandmarkVisible(frame.landmarks[FULL_POSE_INDEX.LEFT_ANKLE], minVis) &&
      isLandmarkVisible(frame.landmarks[FULL_POSE_INDEX.LEFT_HEEL], minVis) &&
      isLandmarkVisible(frame.landmarks[FULL_POSE_INDEX.LEFT_FOOT_INDEX], minVis);
    const rightVisible =
      isLandmarkVisible(frame.landmarks[FULL_POSE_INDEX.RIGHT_ANKLE], minVis) &&
      isLandmarkVisible(frame.landmarks[FULL_POSE_INDEX.RIGHT_HEEL], minVis) &&
      isLandmarkVisible(frame.landmarks[FULL_POSE_INDEX.RIGHT_FOOT_INDEX], minVis);

    if (!leftVisible && !rightVisible) {
      this.movementState = 'insufficient_foot_visibility';
      this.currentMeasurements = {
        heelElevationNormDelta: null,
        feetVisible: 'false',
      };
      this.pushCandidate(
        'tracking_lost',
        'Step back slightly so heels and toes remain clearly visible in camera frame.',
        'warning',
        null,
        frame.timestampMs,
      );
      return;
    }

    const scale = computeTorsoScaleSafe(frame, imageAspectRatio);
    if (scale === null) {
      this.handleTrackingLoss(frame.timestampMs);
      return;
    }

    const lHeel = leftVisible ? getImageJointPoint(frame, FULL_POSE_INDEX.LEFT_HEEL, imageAspectRatio, minVis) : null;
    const lToe = leftVisible ? getImageJointPoint(frame, FULL_POSE_INDEX.LEFT_FOOT_INDEX, imageAspectRatio, minVis) : null;
    const rHeel = rightVisible ? getImageJointPoint(frame, FULL_POSE_INDEX.RIGHT_HEEL, imageAspectRatio, minVis) : null;
    const rToe = rightVisible ? getImageJointPoint(frame, FULL_POSE_INDEX.RIGHT_FOOT_INDEX, imageAspectRatio, minVis) : null;

    const lDiff = lHeel && lToe ? (lToe.y - lHeel.y) / scale : null;
    const rDiff = rHeel && rToe ? (rToe.y - rHeel.y) / scale : null;
    const rawMetric = meanFinite([lDiff, rDiff]);
    if (rawMetric === null) {
      this.handleTrackingLoss(frame.timestampMs);
      return;
    }

    if (this.baselineHeelMetric === null) {
      this.baselineHeelMetric = rawMetric;
      this.movementState = 'lowered';
      this.currentMeasurements = {
        heelElevationNormDelta: 0,
        feetVisible: 'true',
      };
      return;
    }

    // Track slightly downward drift into baseline only while standing lowered
    const rawDelta = rawMetric - this.baselineHeelMetric;
    if (this.movementState === 'lowered' && rawDelta < 0.005) {
      this.baselineHeelMetric = 0.2 * rawMetric + 0.8 * this.baselineHeelMetric;
    }

    this.smoothedHeelDelta = emaSmooth(this.smoothedHeelDelta, rawMetric - this.baselineHeelMetric, 0.45);
    const delta = this.smoothedHeelDelta ?? 0;

    this.currentMeasurements = {
      heelElevationNormDelta: Math.round(delta * 1000) / 1000,
      feetVisible: 'true',
    };

    if (this.movementState === 'lowered') {
      if (delta >= CALF_RAISE_THRESHOLDS.RAISE_ENTER_DELTA) {
        this.movementState = 'raising';
        this.repStartMs = frame.timestampMs;
        this.reachedPeak = false;
        this.maxLiftDelta = delta;
      }
      return;
    }

    this.maxLiftDelta = Math.max(this.maxLiftDelta, delta);

    if (this.movementState === 'raising') {
      if (delta >= CALF_RAISE_THRESHOLDS.PEAK_RAISE_DELTA) {
        this.movementState = 'elevated';
        this.reachedPeak = true;
      } else if (delta <= CALF_RAISE_THRESHOLDS.LOWER_RETURN_DELTA) {
        this.recordIncompleteRep(frame.timestampMs, 'Lowered heels before full calf raise peak.');
        this.movementState = 'lowered';
        this.repStartMs = null;
      }
      return;
    }

    if (this.movementState === 'elevated') {
      if (delta < CALF_RAISE_THRESHOLDS.PEAK_RAISE_DELTA * 0.7) {
        this.movementState = 'lowering';
      }
      return;
    }

    if (this.movementState === 'lowering') {
      if (delta <= CALF_RAISE_THRESHOLDS.LOWER_RETURN_DELTA) {
        const dur = this.repStartMs !== null ? frame.timestampMs - this.repStartMs : 0;
        if (this.reachedPeak && dur >= CALF_RAISE_THRESHOLDS.MIN_REP_DURATION_MS) {
          this.recordValidRep(dur, frame.timestampMs, {
            peakHeelElevationDelta: Math.round(this.maxLiftDelta * 1000) / 1000,
          });
        } else {
          this.recordIncompleteRep(frame.timestampMs, 'Incomplete calf raise tempo/range.');
        }
        this.movementState = 'lowered';
        this.reachedPeak = false;
        this.repStartMs = null;
      }
    }
  }
}

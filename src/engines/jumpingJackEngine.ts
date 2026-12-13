import type { PoseFrame } from '../types/contracts.js';
import {
  BaseExerciseEngine,
  computeTorsoScaleSafe,
  dist3,
  emaSmooth,
  FULL_POSE_INDEX,
  getImageJointPoint,
  midpoint3,
} from './exerciseEngineUtils.js';

/**
 * Engineering heuristic thresholds for Jumping Jack tracking:
 * - Arms overhead metric: (shoulderMidY - wristMidY) / torsoScale >= 0.25 open, <= -0.35 closed
 * - Ankle spread normalized: ||leftAnkle - rightAnkle|| / torsoScale >= 0.65 open, <= 0.45 closed
 * - Cycle duration >= 350ms
 */
export const JUMPING_JACK_THRESHOLDS = {
  OPEN_WRIST_ELEVATION: 0.25,
  CLOSED_WRIST_ELEVATION: -0.35,
  OPEN_ANKLE_SPREAD: 0.65,
  CLOSED_ANKLE_SPREAD: 0.45,
  MIN_REP_DURATION_MS: 350,
} as const;

export class JumpingJackEngine extends BaseExerciseEngine {
  readonly exerciseId = 'jumping_jack' as const;
  readonly measurementType = 'repetitions' as const;

  private smoothedWristElev: number | null = null;
  private smoothedAnkleSpread: number | null = null;
  private reachedOpen = false;
  private repStartMs: number | null = null;
  private peakWristInRep = -10;
  private peakSpreadInRep = 0;

  protected resetExerciseState(): void {
    this.smoothedWristElev = null;
    this.smoothedAnkleSpread = null;
    this.reachedOpen = false;
    this.repStartMs = null;
    this.peakWristInRep = -10;
    this.peakSpreadInRep = 0;
  }

  protected override onPauseOrTrackingLost(): void {
    this.reachedOpen = false;
    this.repStartMs = null;
  }

  protected evaluateFrame(frame: PoseFrame, imageAspectRatio: number): void {
    const scale = computeTorsoScaleSafe(frame, imageAspectRatio);
    const sh = midpoint3(
      getImageJointPoint(frame, FULL_POSE_INDEX.LEFT_SHOULDER, imageAspectRatio),
      getImageJointPoint(frame, FULL_POSE_INDEX.RIGHT_SHOULDER, imageAspectRatio),
    );
    const wr = midpoint3(
      getImageJointPoint(frame, FULL_POSE_INDEX.LEFT_WRIST, imageAspectRatio),
      getImageJointPoint(frame, FULL_POSE_INDEX.RIGHT_WRIST, imageAspectRatio),
    );
    const la = getImageJointPoint(frame, FULL_POSE_INDEX.LEFT_ANKLE, imageAspectRatio);
    const ra = getImageJointPoint(frame, FULL_POSE_INDEX.RIGHT_ANKLE, imageAspectRatio);
    const ankleSpreadRaw = dist3(la, ra);

    if (scale === null || !sh || !wr || ankleSpreadRaw === null) {
      this.handleTrackingLoss(frame.timestampMs);
      return;
    }

    const wristElevRaw = (sh.y - wr.y) / scale;
    const spreadNormRaw = ankleSpreadRaw / scale;

    this.smoothedWristElev = emaSmooth(this.smoothedWristElev, wristElevRaw, 0.45);
    this.smoothedAnkleSpread = emaSmooth(this.smoothedAnkleSpread, spreadNormRaw, 0.45);

    const wristElev = this.smoothedWristElev ?? wristElevRaw;
    const ankleSpread = this.smoothedAnkleSpread ?? spreadNormRaw;

    this.currentMeasurements = {
      wristElevationNorm: Math.round(wristElev * 100) / 100,
      ankleSpreadNorm: Math.round(ankleSpread * 100) / 100,
    };

    const isClosed =
      wristElev <= JUMPING_JACK_THRESHOLDS.CLOSED_WRIST_ELEVATION &&
      ankleSpread <= JUMPING_JACK_THRESHOLDS.CLOSED_ANKLE_SPREAD;
    const isOpen =
      wristElev >= JUMPING_JACK_THRESHOLDS.OPEN_WRIST_ELEVATION &&
      ankleSpread >= JUMPING_JACK_THRESHOLDS.OPEN_ANKLE_SPREAD;

    if (this.movementState === 'idle' || this.movementState === 'tracking_lost') {
      this.movementState = isClosed ? 'closed' : 'ready';
      return;
    }

    if (this.movementState === 'ready' && isClosed) {
      this.movementState = 'closed';
      return;
    }

    if (this.movementState === 'closed') {
      if (wristElev > -0.15 || ankleSpread > 0.5) {
        this.movementState = 'opening';
        this.repStartMs = frame.timestampMs;
        this.reachedOpen = false;
        this.peakWristInRep = wristElev;
        this.peakSpreadInRep = ankleSpread;
      }
      return;
    }

    this.peakWristInRep = Math.max(this.peakWristInRep, wristElev);
    this.peakSpreadInRep = Math.max(this.peakSpreadInRep, ankleSpread);

    if (this.movementState === 'opening') {
      if (isOpen) {
        this.movementState = 'open';
        this.reachedOpen = true;
      } else if (isClosed) {
        this.recordIncompleteRep(frame.timestampMs, 'Arms/feet closed before full open jack.');
        this.pushCandidate(
          'arm_elevation',
          'Bring wrists overhead while jumping feet out cleanly.',
          'warning',
          Math.round(this.peakWristInRep * 100) / 100,
          frame.timestampMs,
        );
        this.movementState = 'closed';
        this.repStartMs = null;
      }
      return;
    }

    if (this.movementState === 'open') {
      if (!isOpen) {
        this.movementState = 'closing';
      }
      return;
    }

    if (this.movementState === 'closing') {
      if (isClosed) {
        const durationMs =
          this.repStartMs !== null ? frame.timestampMs - this.repStartMs : 0;
        if (this.reachedOpen && durationMs >= JUMPING_JACK_THRESHOLDS.MIN_REP_DURATION_MS) {
          this.recordValidRep(durationMs, frame.timestampMs, {
            peakWristElevation: Math.round(this.peakWristInRep * 100) / 100,
            peakAnkleSpread: Math.round(this.peakSpreadInRep * 100) / 100,
          });
        } else {
          this.recordIncompleteRep(frame.timestampMs, 'Incomplete jumping jack rhythm.');
        }
        this.movementState = 'closed';
        this.reachedOpen = false;
        this.repStartMs = null;
      }
    }
  }
}

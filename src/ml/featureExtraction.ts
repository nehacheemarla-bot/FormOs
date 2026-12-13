import { computeAngleDeg, type Vec3 } from '../engines/poseGeometry.js';
import type { RawPoseSample } from './datasetTypes.js';
import { BLAZEPOSE_INDICES, normalizePoseSample, type NormalizedPoseResult } from './poseNormalization.js';

export const STATIC_FRAME_FEATURE_NAMES = [
  'left_knee_angle_deg',
  'right_knee_angle_deg',
  'left_hip_angle_deg',
  'right_hip_angle_deg',
  'left_elbow_angle_deg',
  'right_elbow_angle_deg',
  'left_shoulder_angle_deg',
  'right_shoulder_angle_deg',
  'torso_inclination_deg',
  'hip_height_norm_y',
  'wrist_elevation_rel_shoulder',
  'knee_elevation_rel_hip',
  'ankle_separation_norm',
  'wrist_separation_norm',
  'shoulder_hip_alignment_y',
  'hip_ankle_alignment_y',
  'lr_knee_angle_diff_deg',
  'lr_hip_angle_diff_deg',
] as const;

export const VELOCITY_FRAME_FEATURE_NAMES = [
  'mean_knee_angle_velocity_deg_s',
  'mean_hip_angle_velocity_deg_s',
  'wrist_elevation_velocity_s',
] as const;

export const FRAME_FEATURE_NAMES = [
  ...STATIC_FRAME_FEATURE_NAMES,
  ...VELOCITY_FRAME_FEATURE_NAMES,
] as const;

export type FrameFeatureName = (typeof FRAME_FEATURE_NAMES)[number];

export interface ExtractedFrameFeatures {
  timestampMs: number;
  trackingConfidence: number;
  normalizedValid: boolean;
  values: Record<FrameFeatureName, number | null>;
}

const EPSILON = 1e-6;

function meanDefined(vals: Array<number | null>): number | null {
  const valid = vals.filter((v): v is number => v !== null && Number.isFinite(v));
  if (valid.length === 0) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

function midpointVec(a: Vec3 | null, b: Vec3 | null): Vec3 | null {
  if (a && b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
  }
  return a ?? b;
}

function euclideanDistance(a: Vec3 | null, b: Vec3 | null): number | null {
  if (!a || !b) return null;
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function jointAngleFromNormalized(
  norm: NormalizedPoseResult,
  idxA: number,
  idxB: number,
  idxC: number,
): number | null {
  const a = norm.landmarks[idxA] ?? null;
  const b = norm.landmarks[idxB] ?? null;
  const c = norm.landmarks[idxC] ?? null;
  if (!a || !b || !c) {
    return null;
  }
  return computeAngleDeg(a, b, c);
}

function computeNormalizedTorsoInclination(norm: NormalizedPoseResult): number | null {
  const shoulderMid = midpointVec(
    norm.landmarks[BLAZEPOSE_INDICES.LEFT_SHOULDER] ?? null,
    norm.landmarks[BLAZEPOSE_INDICES.RIGHT_SHOULDER] ?? null,
  );
  const hipMid = midpointVec(
    norm.landmarks[BLAZEPOSE_INDICES.LEFT_HIP] ?? null,
    norm.landmarks[BLAZEPOSE_INDICES.RIGHT_HIP] ?? null,
  );
  if (!shoulderMid || !hipMid) {
    return null;
  }
  const dx = shoulderMid.x - hipMid.x;
  const dy = shoulderMid.y - hipMid.y;
  const dz = shoulderMid.z - hipMid.z;
  const len = Math.hypot(dx, dy, dz);
  if (len <= EPSILON) {
    return null;
  }
  // +Y points downward in MediaPipe image and world coordinates, so upright vertical is (0, -1, 0).
  const cosUp = Math.max(-1, Math.min(1, -dy / len));
  return (Math.acos(cosUp) * 180) / Math.PI;
}

/**
 * Extracts all 18 static kinematic features from a single normalized pose frame.
 * Never embeds participant IDs, labels, filenames, or clip indices.
 */
export function extractStaticFrameFeatures(
  sample: RawPoseSample,
  minVisibility = 0.45,
): Omit<ExtractedFrameFeatures, 'values'> & {
  values: Record<(typeof STATIC_FRAME_FEATURE_NAMES)[number], number | null>;
} {
  const norm = normalizePoseSample(sample, minVisibility);

  if (!norm.valid) {
    return {
      timestampMs: sample.timestampMs,
      trackingConfidence: sample.trackingConfidence,
      normalizedValid: false,
      values: {
        left_knee_angle_deg: null,
        right_knee_angle_deg: null,
        left_hip_angle_deg: null,
        right_hip_angle_deg: null,
        left_elbow_angle_deg: null,
        right_elbow_angle_deg: null,
        left_shoulder_angle_deg: null,
        right_shoulder_angle_deg: null,
        torso_inclination_deg: null,
        hip_height_norm_y: null,
        wrist_elevation_rel_shoulder: null,
        knee_elevation_rel_hip: null,
        ankle_separation_norm: null,
        wrist_separation_norm: null,
        shoulder_hip_alignment_y: null,
        hip_ankle_alignment_y: null,
        lr_knee_angle_diff_deg: null,
        lr_hip_angle_diff_deg: null,
      },
    };
  }

  const leftKnee = jointAngleFromNormalized(
    norm,
    BLAZEPOSE_INDICES.LEFT_HIP,
    BLAZEPOSE_INDICES.LEFT_KNEE,
    BLAZEPOSE_INDICES.LEFT_ANKLE,
  );
  const rightKnee = jointAngleFromNormalized(
    norm,
    BLAZEPOSE_INDICES.RIGHT_HIP,
    BLAZEPOSE_INDICES.RIGHT_KNEE,
    BLAZEPOSE_INDICES.RIGHT_ANKLE,
  );
  const leftHip = jointAngleFromNormalized(
    norm,
    BLAZEPOSE_INDICES.LEFT_SHOULDER,
    BLAZEPOSE_INDICES.LEFT_HIP,
    BLAZEPOSE_INDICES.LEFT_KNEE,
  );
  const rightHip = jointAngleFromNormalized(
    norm,
    BLAZEPOSE_INDICES.RIGHT_SHOULDER,
    BLAZEPOSE_INDICES.RIGHT_HIP,
    BLAZEPOSE_INDICES.RIGHT_KNEE,
  );
  const leftElbow = jointAngleFromNormalized(
    norm,
    BLAZEPOSE_INDICES.LEFT_SHOULDER,
    BLAZEPOSE_INDICES.LEFT_ELBOW,
    BLAZEPOSE_INDICES.LEFT_WRIST,
  );
  const rightElbow = jointAngleFromNormalized(
    norm,
    BLAZEPOSE_INDICES.RIGHT_SHOULDER,
    BLAZEPOSE_INDICES.RIGHT_ELBOW,
    BLAZEPOSE_INDICES.RIGHT_WRIST,
  );
  const leftShoulder = jointAngleFromNormalized(
    norm,
    BLAZEPOSE_INDICES.LEFT_HIP,
    BLAZEPOSE_INDICES.LEFT_SHOULDER,
    BLAZEPOSE_INDICES.LEFT_ELBOW,
  );
  const rightShoulder = jointAngleFromNormalized(
    norm,
    BLAZEPOSE_INDICES.RIGHT_HIP,
    BLAZEPOSE_INDICES.RIGHT_SHOULDER,
    BLAZEPOSE_INDICES.RIGHT_ELBOW,
  );

  const shoulderMid = midpointVec(
    norm.landmarks[BLAZEPOSE_INDICES.LEFT_SHOULDER] ?? null,
    norm.landmarks[BLAZEPOSE_INDICES.RIGHT_SHOULDER] ?? null,
  );
  const hipMid = midpointVec(
    norm.landmarks[BLAZEPOSE_INDICES.LEFT_HIP] ?? null,
    norm.landmarks[BLAZEPOSE_INDICES.RIGHT_HIP] ?? null,
  );
  const wristMid = midpointVec(
    norm.landmarks[BLAZEPOSE_INDICES.LEFT_WRIST] ?? null,
    norm.landmarks[BLAZEPOSE_INDICES.RIGHT_WRIST] ?? null,
  );
  const kneeMid = midpointVec(
    norm.landmarks[BLAZEPOSE_INDICES.LEFT_KNEE] ?? null,
    norm.landmarks[BLAZEPOSE_INDICES.RIGHT_KNEE] ?? null,
  );
  const ankleMid = midpointVec(
    norm.landmarks[BLAZEPOSE_INDICES.LEFT_ANKLE] ?? null,
    norm.landmarks[BLAZEPOSE_INDICES.RIGHT_ANKLE] ?? null,
  );

  const hipHeightNormY = hipMid && ankleMid ? ankleMid.y - hipMid.y : null;
  const wristElevationRelShoulder = shoulderMid && wristMid ? shoulderMid.y - wristMid.y : null;
  const kneeElevationRelHip = hipMid && kneeMid ? hipMid.y - kneeMid.y : null;
  const ankleSeparationNorm = euclideanDistance(
    norm.landmarks[BLAZEPOSE_INDICES.LEFT_ANKLE] ?? null,
    norm.landmarks[BLAZEPOSE_INDICES.RIGHT_ANKLE] ?? null,
  );
  const wristSeparationNorm = euclideanDistance(
    norm.landmarks[BLAZEPOSE_INDICES.LEFT_WRIST] ?? null,
    norm.landmarks[BLAZEPOSE_INDICES.RIGHT_WRIST] ?? null,
  );
  const shoulderHipAlignmentY =
    shoulderMid && hipMid ? Math.abs(shoulderMid.y - hipMid.y) : null;
  const hipAnkleAlignmentY = hipMid && ankleMid ? Math.abs(hipMid.y - ankleMid.y) : null;

  const lrKneeDiff = leftKnee !== null && rightKnee !== null ? Math.abs(leftKnee - rightKnee) : null;
  const lrHipDiff = leftHip !== null && rightHip !== null ? Math.abs(leftHip - rightHip) : null;

  return {
    timestampMs: sample.timestampMs,
    trackingConfidence: sample.trackingConfidence,
    normalizedValid: true,
    values: {
      left_knee_angle_deg: leftKnee,
      right_knee_angle_deg: rightKnee,
      left_hip_angle_deg: leftHip,
      right_hip_angle_deg: rightHip,
      left_elbow_angle_deg: leftElbow,
      right_elbow_angle_deg: rightElbow,
      left_shoulder_angle_deg: leftShoulder,
      right_shoulder_angle_deg: rightShoulder,
      torso_inclination_deg: computeNormalizedTorsoInclination(norm),
      hip_height_norm_y: hipHeightNormY,
      wrist_elevation_rel_shoulder: wristElevationRelShoulder,
      knee_elevation_rel_hip: kneeElevationRelHip,
      ankle_separation_norm: ankleSeparationNorm,
      wrist_separation_norm: wristSeparationNorm,
      shoulder_hip_alignment_y: shoulderHipAlignmentY,
      hip_ankle_alignment_y: hipAnkleAlignmentY,
      lr_knee_angle_diff_deg: lrKneeDiff,
      lr_hip_angle_diff_deg: lrHipDiff,
    },
  };
}

/**
 * Extracts ordered per-frame feature vectors (including temporal finite-difference velocities)
 * strictly within a single clip sequence without crossing clip boundaries.
 */
export function extractClipFrameFeatures(
  samples: RawPoseSample[],
  minVisibility = 0.45,
): ExtractedFrameFeatures[] {
  const staticFrames = samples.map((s) => extractStaticFrameFeatures(s, minVisibility));

  return staticFrames.map((curr, index) => {
    const prev = index > 0 ? staticFrames[index - 1] : null;
    const dtSec = prev ? (curr.timestampMs - prev.timestampMs) / 1000 : 0;

    const currMeanKnee = meanDefined([
      curr.values.left_knee_angle_deg,
      curr.values.right_knee_angle_deg,
    ]);
    const prevMeanKnee = prev
      ? meanDefined([prev.values.left_knee_angle_deg, prev.values.right_knee_angle_deg])
      : null;

    const currMeanHip = meanDefined([
      curr.values.left_hip_angle_deg,
      curr.values.right_hip_angle_deg,
    ]);
    const prevMeanHip = prev
      ? meanDefined([prev.values.left_hip_angle_deg, prev.values.right_hip_angle_deg])
      : null;

    const currWrist = curr.values.wrist_elevation_rel_shoulder;
    const prevWrist = prev ? prev.values.wrist_elevation_rel_shoulder : null;

    const kneeVel =
      dtSec > EPSILON && currMeanKnee !== null && prevMeanKnee !== null
        ? (currMeanKnee - prevMeanKnee) / dtSec
        : null;
    const hipVel =
      dtSec > EPSILON && currMeanHip !== null && prevMeanHip !== null
        ? (currMeanHip - prevMeanHip) / dtSec
        : null;
    const wristVel =
      dtSec > EPSILON && currWrist !== null && prevWrist !== null
        ? (currWrist - prevWrist) / dtSec
        : null;

    return {
      timestampMs: curr.timestampMs,
      trackingConfidence: curr.trackingConfidence,
      normalizedValid: curr.normalizedValid,
      values: {
        ...curr.values,
        mean_knee_angle_velocity_deg_s: kneeVel,
        mean_hip_angle_velocity_deg_s: hipVel,
        wrist_elevation_velocity_s: wristVel,
      },
    };
  });
}

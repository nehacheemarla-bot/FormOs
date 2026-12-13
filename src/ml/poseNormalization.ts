import type { LandmarkSpace, Vec3 } from '../engines/poseGeometry.js';
import type { RawPoseSample } from './datasetTypes.js';

export const BLAZEPOSE_INDICES = {
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
} as const;

export interface NormalizedPoseResult {
  timestampMs: number;
  space: LandmarkSpace;
  valid: boolean;
  torsoScale: number | null;
  hipMidpointRaw: Vec3 | null;
  shoulderMidpointRaw: Vec3 | null;
  /** 33 landmarks centered at hipMidpointRaw and scaled by torsoScale; missing landmarks stay null. */
  landmarks: Array<Vec3 | null>;
}

const DEFAULT_MIN_VISIBILITY = 0.45;
const MIN_TORSO_SCALE = 1e-4;

function isFinitePoint(p: { x: number; y: number; z: number } | undefined): p is Vec3 {
  return (
    p !== undefined &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    Number.isFinite(p.z)
  );
}

function isImageLandmarkVisible(
  sample: RawPoseSample,
  index: number,
  minVisibility: number,
): boolean {
  const lm = sample.landmarks[index];
  if (!isFinitePoint(lm)) {
    return false;
  }
  return Number.isFinite(lm.visibility) && lm.visibility >= minVisibility;
}

function getPreferredRawPoint(
  sample: RawPoseSample,
  index: number,
  preferWorld: boolean,
  minVisibility: number,
): Vec3 | null {
  if (!isImageLandmarkVisible(sample, index, minVisibility)) {
    return null;
  }
  if (preferWorld) {
    const worldLm = sample.worldLandmarks?.[index];
    if (isFinitePoint(worldLm)) {
      return { x: worldLm.x, y: worldLm.y, z: worldLm.z };
    }
    return null;
  }
  const img = sample.landmarks[index]!;
  return {
    x: img.x * sample.imageAspectRatio,
    y: img.y,
    z: 0,
  };
}

function midpointOfVisible(points: Array<Vec3 | null>): Vec3 | null {
  const present = points.filter((p): p is Vec3 => p !== null);
  if (present.length === 0) {
    return null;
  }
  const sum = present.reduce(
    (acc, pt) => ({ x: acc.x + pt.x, y: acc.y + pt.y, z: acc.z + pt.z }),
    { x: 0, y: 0, z: 0 },
  );
  return {
    x: sum.x / present.length,
    y: sum.y / present.length,
    z: sum.z / present.length,
  };
}

function canUseConsistentWorldSpace(sample: RawPoseSample, minVisibility: number): boolean {
  if (!sample.worldLandmarks || sample.worldLandmarks.length !== 33) {
    return false;
  }
  const required = [
    BLAZEPOSE_INDICES.LEFT_SHOULDER,
    BLAZEPOSE_INDICES.RIGHT_SHOULDER,
    BLAZEPOSE_INDICES.LEFT_HIP,
    BLAZEPOSE_INDICES.RIGHT_HIP,
  ];
  return required.every(
    (idx) =>
      !isImageLandmarkVisible(sample, idx, minVisibility) ||
      isFinitePoint(sample.worldLandmarks?.[idx]),
  );
}

/**
 * Reproducibly centers landmarks at hipMidpoint and normalizes coordinates by torso scale
 * S = ||shoulderMidpoint - hipMidpoint||_2. Uses metric MediaPipe worldLandmarks when valid
 * across anchor joints, else aspect-ratio-corrected 2D normalized image landmarks.
 * Missing or occluded landmarks remain explicitly null (never zero-filled).
 */
export function normalizePoseSample(
  sample: RawPoseSample,
  minVisibility = DEFAULT_MIN_VISIBILITY,
): NormalizedPoseResult {
  const useWorld = canUseConsistentWorldSpace(sample, minVisibility);
  const space: LandmarkSpace = useWorld ? 'world_3d' : 'image_2d';

  const rawPoints: Array<Vec3 | null> = Array.from({ length: 33 }, (_, i) =>
    getPreferredRawPoint(sample, i, useWorld, minVisibility),
  );

  const hipMidpointRaw = midpointOfVisible([
    rawPoints[BLAZEPOSE_INDICES.LEFT_HIP] ?? null,
    rawPoints[BLAZEPOSE_INDICES.RIGHT_HIP] ?? null,
  ]);
  const shoulderMidpointRaw = midpointOfVisible([
    rawPoints[BLAZEPOSE_INDICES.LEFT_SHOULDER] ?? null,
    rawPoints[BLAZEPOSE_INDICES.RIGHT_SHOULDER] ?? null,
  ]);

  if (!hipMidpointRaw || !shoulderMidpointRaw) {
    return {
      timestampMs: sample.timestampMs,
      space,
      valid: false,
      torsoScale: null,
      hipMidpointRaw,
      shoulderMidpointRaw,
      landmarks: Array.from({ length: 33 }, () => null),
    };
  }

  const dx = shoulderMidpointRaw.x - hipMidpointRaw.x;
  const dy = shoulderMidpointRaw.y - hipMidpointRaw.y;
  const dz = shoulderMidpointRaw.z - hipMidpointRaw.z;
  const torsoScale = Math.hypot(dx, dy, dz);

  if (!Number.isFinite(torsoScale) || torsoScale <= MIN_TORSO_SCALE) {
    return {
      timestampMs: sample.timestampMs,
      space,
      valid: false,
      torsoScale: null,
      hipMidpointRaw,
      shoulderMidpointRaw,
      landmarks: Array.from({ length: 33 }, () => null),
    };
  }

  const normalized = rawPoints.map((pt) => {
    if (!pt) {
      return null;
    }
    return {
      x: (pt.x - hipMidpointRaw.x) / torsoScale,
      y: (pt.y - hipMidpointRaw.y) / torsoScale,
      z: (pt.z - hipMidpointRaw.z) / torsoScale,
    };
  });

  return {
    timestampMs: sample.timestampMs,
    space,
    valid: true,
    torsoScale,
    hipMidpointRaw,
    shoulderMidpointRaw,
    landmarks: normalized,
  };
}

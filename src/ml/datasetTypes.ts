import { z } from 'zod';
import {
  NormalizedLandmarkSampleSchema,
  RECOGNITION_CLASS_LABELS,
} from './exerciseRecognitionTypes.js';

export const DATASET_SCHEMA_VERSION = '1.0.0' as const;
export const DATASET_CONSENT_VERSION = 'formos-ml-consent-v1' as const;
export const DEFAULT_COLLECTION_TARGET_FPS = 15;
export const DEFAULT_MIN_FRAME_VISIBILITY = 0.45;
export const EXPECTED_BLAZEPOSE_LANDMARKS = 33;

export const CAMERA_ORIENTATION_VALUES = [
  'side_profile',
  'side_or_45_deg',
  'front_facing',
  'front_or_45_deg',
] as const;

export type DatasetCameraOrientation = (typeof CAMERA_ORIENTATION_VALUES)[number];

/**
 * Anonymous participant identifiers only (e.g., p01, team_a).
 * Rejects email addresses, whitespace, and punctuation that could leak personal identity.
 */
export const ANONYMOUS_PARTICIPANT_ID_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,31}$/;

export function validateAnonymousParticipantId(rawId: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = rawId.trim();
  if (!trimmed) {
    return { valid: false, normalized: '', error: 'Participant ID is required.' };
  }
  if (trimmed.includes('@')) {
    return {
      valid: false,
      normalized: trimmed,
      error: 'Use an anonymous ID (for example p01), never an email address.',
    };
  }
  if (!ANONYMOUS_PARTICIPANT_ID_REGEX.test(trimmed)) {
    return {
      valid: false,
      normalized: trimmed,
      error: 'Participant ID must be 2–32 chars of letters, numbers, "-" or "_".',
    };
  }
  return { valid: true, normalized: trimmed };
}

export const WorldLandmarkSampleSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
  visibility: z.number().min(0).max(1).optional(),
  presence: z.number().min(0).max(1).optional(),
});
export type WorldLandmarkSample = z.infer<typeof WorldLandmarkSampleSchema>;

export const RawImageLandmarkSampleSchema = NormalizedLandmarkSampleSchema.extend({
  presence: z.number().min(0).max(1).optional(),
});
export type RawImageLandmarkSample = z.infer<typeof RawImageLandmarkSampleSchema>;

/**
 * Extends TimestampedPoseSampleSchema fields with optional worldLandmarks and captured video frame size
 * while preserving exact MediaPipe normalization without fabricating missing fields.
 */
export const RawPoseSampleSchema = z.object({
  timestampMs: z.number().nonnegative().finite(),
  landmarks: z.array(RawImageLandmarkSampleSchema).length(EXPECTED_BLAZEPOSE_LANDMARKS),
  worldLandmarks: z.array(WorldLandmarkSampleSchema).length(EXPECTED_BLAZEPOSE_LANDMARKS).optional(),
  trackingConfidence: z.number().min(0).max(1),
  imageAspectRatio: z.number().positive().finite(),
  frameWidth: z.number().int().positive().optional(),
  frameHeight: z.number().int().positive().optional(),
});
export type RawPoseSample = z.infer<typeof RawPoseSampleSchema>;

export const RawRecordedClipSchema = z.object({
  schemaVersion: z.literal(DATASET_SCHEMA_VERSION),
  clipId: z.string().min(1),
  participantId: z
    .string()
    .regex(ANONYMOUS_PARTICIPANT_ID_REGEX, 'Anonymous participantId required (2–32 chars).'),
  exerciseId: z.enum(RECOGNITION_CLASS_LABELS),
  cameraOrientation: z.enum(CAMERA_ORIENTATION_VALUES),
  consentAccepted: z.literal(true),
  consentVersion: z.literal(DATASET_CONSENT_VERSION),
  captureTimestamp: z.string().min(1),
  targetSampleRateHz: z.number().positive().max(60),
  durationMs: z.number().nonnegative().finite(),
  actualSampleRate: z.number().nonnegative().finite(),
  modelVersion: z.string().min(1),
  frameCount: z.number().int().nonnegative(),
  validFrameCount: z.number().int().nonnegative(),
  rejectedFrameCount: z.number().int().nonnegative(),
  samples: z.array(RawPoseSampleSchema),
});
export type RawRecordedClip = z.infer<typeof RawRecordedClipSchema>;

export const RawDatasetBundleSchema = z.object({
  schemaVersion: z.literal(DATASET_SCHEMA_VERSION),
  datasetType: z.literal('formos_raw_pose_dataset'),
  synthetic: z.boolean().default(false),
  exportedAtIso: z.string().min(1),
  privacyNotice: z.string().min(1),
  clips: z.array(RawRecordedClipSchema),
});
export type RawDatasetBundle = z.infer<typeof RawDatasetBundleSchema>;

export const FrameRejectionReasonSchema = z.enum([
  'tracking_lost',
  'missing_landmarks',
  'invalid_coordinates',
  'low_visibility',
  'non_monotonic_timestamp',
  'invalid_aspect_ratio',
]);
export type FrameRejectionReason = z.infer<typeof FrameRejectionReasonSchema>;

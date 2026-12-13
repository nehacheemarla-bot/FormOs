import { z } from 'zod';
import { SUPPORTED_EXERCISE_IDS } from '../exercises/exerciseTypes.js';

export const RECOGNITION_CLASS_LABELS = [
  ...SUPPORTED_EXERCISE_IDS,
  'idle',
  'unknown',
] as const;

export type RecognitionClassLabel = (typeof RECOGNITION_CLASS_LABELS)[number];

export const NormalizedLandmarkSampleSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
  visibility: z.number().min(0).max(1),
});

export const TimestampedPoseSampleSchema = z.object({
  timestampMs: z.number().nonnegative().finite(),
  landmarks: z.array(NormalizedLandmarkSampleSchema).length(33),
  trackingConfidence: z.number().min(0).max(1),
  imageAspectRatio: z.number().positive().finite(),
});
export type TimestampedPoseSample = z.infer<typeof TimestampedPoseSampleSchema>;

export const ExerciseFeatureVectorSchema = z.object({
  timestampMs: z.number().nonnegative().finite(),
  leftKneeAngleDeg: z.number().finite().nullable(),
  rightKneeAngleDeg: z.number().finite().nullable(),
  leftHipAngleDeg: z.number().finite().nullable(),
  rightHipAngleDeg: z.number().finite().nullable(),
  leftElbowAngleDeg: z.number().finite().nullable(),
  rightElbowAngleDeg: z.number().finite().nullable(),
  leftShoulderAngleDeg: z.number().finite().nullable(),
  rightShoulderAngleDeg: z.number().finite().nullable(),
  torsoInclinationDeg: z.number().finite().nullable(),
  hipCenterNormalizedY: z.number().finite().nullable(),
  wristToShoulderDeltaY: z.number().finite().nullable(),
  ankleSpreadNormalizedX: z.number().finite().nullable(),
  trackingConfidence: z.number().min(0).max(1),
});
export type ExerciseFeatureVector = z.infer<typeof ExerciseFeatureVectorSchema>;

export const TemporalFeatureWindowSchema = z.object({
  windowStartMs: z.number().nonnegative().finite(),
  windowEndMs: z.number().nonnegative().finite(),
  frameCount: z.number().int().positive(),
  frames: z.array(ExerciseFeatureVectorSchema).min(1),
  summaryStats: z.object({
    meanKneeAngleDeg: z.number().finite().nullable(),
    kneeAngleRangeDeg: z.number().finite().nullable(),
    meanElbowAngleDeg: z.number().finite().nullable(),
    elbowAngleRangeDeg: z.number().finite().nullable(),
    hipVerticalDispNorm: z.number().finite().nullable(),
  }),
});
export type TemporalFeatureWindow = z.infer<typeof TemporalFeatureWindowSchema>;

export const ExerciseRecognitionPredictionSchema = z.object({
  predictedExerciseId: z.enum(RECOGNITION_CLASS_LABELS),
  confidence: z.number().min(0).max(1),
  rejectedLowConfidence: z.boolean(),
  rejectedAsIdle: z.boolean(),
  modelVersion: z.string().min(1),
  timestampMs: z.number().nonnegative().finite(),
});
export type ExerciseRecognitionPrediction = z.infer<
  typeof ExerciseRecognitionPredictionSchema
>;

export const DEFAULT_CLASSIFIER_MIN_CONFIDENCE = 0.72;
export const DEFAULT_TEMPORAL_WINDOW_FRAMES = 30;

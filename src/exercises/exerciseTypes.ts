import { z } from 'zod';

export const SUPPORTED_EXERCISE_IDS = [
  'bodyweight_squat',
  'push_up',
  'forward_lunge',
  'forearm_plank',
  'jumping_jack',
  'high_knees',
  'mountain_climber',
  'crunch',
  'glute_bridge',
  'calf_raise',
] as const;

export type SupportedExerciseId = (typeof SUPPORTED_EXERCISE_IDS)[number];

export type ExerciseMeasurementType = 'repetitions' | 'timed_hold';

export type ExerciseCameraOrientation =
  | 'side_profile'
  | 'side_or_45_deg'
  | 'front_facing'
  | 'front_or_45_deg';

export type ExerciseDifficulty = 'beginner' | 'intermediate' | 'advanced';

export type ExerciseDemoAssetType =
  | 'glb_animation'
  | 'gltf_animation'
  | 'gif'
  | 'video'
  | 'image'
  | 'svg_diagram'
  | 'none';

export interface ExerciseDemoAsset {
  exerciseId: SupportedExerciseId;
  assetType: ExerciseDemoAssetType;
  assetUrl: string | null;
  animationClipName: string | null;
  attribution: string | null;
  licenceInfo: string | null;
  playbackSpeed: number;
  recommendedViewingAngle: ExerciseCameraOrientation;
  isInteractive3D: boolean;
}

export interface ExerciseDefinition {
  exerciseId: SupportedExerciseId;
  exerciseDBId: string | null;
  exerciseDBSearchName: string;
  displayName: string;
  description: string;
  targetMuscles: readonly string[];
  secondaryMuscles: readonly string[];
  requiredEquipment: readonly string[];
  difficulty: ExerciseDifficulty;
  instructions: readonly string[];
  coachingTips: readonly string[];
  recommendedCameraOrientation: ExerciseCameraOrientation;
  measurementType: ExerciseMeasurementType;
  relevantLandmarks: readonly string[];
  /** Distinguishes catalogue availability from automatic pose tracking & ML classification. */
  catalogueAvailable: true;
  demonstrationAvailable: boolean;
  classifierAvailable: boolean;
  trackingEngineAvailable: boolean;
  referenceImage: string | null;
  referenceMediaUrl: string | null;
  optional3DAsset: ExerciseDemoAsset | null;
  supportedMetrics: readonly string[];
  safetyConsiderations: readonly string[];
}

export const ExerciseCatalogItemResponseSchema = z.object({
  exerciseId: z.enum(SUPPORTED_EXERCISE_IDS),
  exerciseDBId: z.string().min(1).nullable(),
  displayName: z.string().min(1),
  description: z.string().min(1),
  targetMuscles: z.array(z.string().min(1)),
  secondaryMuscles: z.array(z.string().min(1)),
  requiredEquipment: z.array(z.string().min(1)),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
  instructions: z.array(z.string().min(1)),
  coachingTips: z.array(z.string().min(1)),
  recommendedCameraOrientation: z.enum([
    'side_profile',
    'side_or_45_deg',
    'front_facing',
    'front_or_45_deg',
  ]),
  measurementType: z.enum(['repetitions', 'timed_hold']),
  relevantLandmarks: z.array(z.string().min(1)),
  catalogueAvailable: z.literal(true),
  demonstrationAvailable: z.boolean(),
  classifierAvailable: z.boolean(),
  trackingEngineAvailable: z.boolean(),
  referenceImage: z.string().nullable(),
  referenceMediaUrl: z.string().nullable(),
  supportedMetrics: z.array(z.string().min(1)),
  safetyConsiderations: z.array(z.string().min(1)),
  metadataSource: z.enum(['local_catalogue', 'exercisedb_v1']),
  attribution: z.string().nullable(),
});

export type EnrichedExerciseDefinition = z.infer<typeof ExerciseCatalogItemResponseSchema>;

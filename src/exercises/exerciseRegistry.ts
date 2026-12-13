import {
  SUPPORTED_EXERCISE_IDS,
  type ExerciseDefinition,
  type ExerciseDemoAsset,
  type SupportedExerciseId,
} from './exerciseTypes.js';

export const EXERCISE_CATALOGUE: readonly ExerciseDefinition[] = [
  {
    exerciseId: 'bodyweight_squat',
    exerciseDBId: null,
    exerciseDBSearchName: 'bodyweight squat',
    displayName: 'Bodyweight Squat',
    description:
      'Foundational lower-body compound movement bending at hips and knees while keeping heels planted and spine neutral.',
    targetMuscles: ['Quadriceps', 'Gluteus maximus'],
    secondaryMuscles: ['Hamstrings', 'Core stabilizers', 'Calves'],
    requiredEquipment: ['bodyweight'],
    difficulty: 'beginner',
    instructions: [
      'Stand with feet shoulder-width apart and toes turned slightly out.',
      'Brace your core, sit hips back, and bend knees smoothly into descent.',
      'Lower to comfortable depth keeping knees tracking over toes.',
      'Drive through mid-foot and heels to return to full standing extension.',
    ],
    coachingTips: [
      'Maintain a steady controlled tempo during both descent and ascent.',
      'Avoid excessive forward torso collapse or inward knee cave.',
    ],
    recommendedCameraOrientation: 'side_or_45_deg',
    measurementType: 'repetitions',
    relevantLandmarks: ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'],
    catalogueAvailable: true,
    demonstrationAvailable: false,
    classifierAvailable: false,
    trackingEngineAvailable: true,
    referenceImage: null,
    referenceMediaUrl: null,
    optional3DAsset: null,
    supportedMetrics: [
      'valid_repetitions',
      'incomplete_repetitions',
      'knee_angle_deg',
      'hip_angle_deg',
      'torso_inclination_deg',
      'squat_depth_class',
      'repetition_duration_ms',
      'tempo_notation',
    ],
    safetyConsiderations: [
      'Stop immediately if you feel sharp knee, hip, or lower-back pain or dizziness.',
      'Current depth and standing knee-angle thresholds are engineering heuristics, not medical criteria.',
    ],
  },
  {
    exerciseId: 'push_up',
    exerciseDBId: null,
    exerciseDBSearchName: 'push-up',
    displayName: 'Push-Up',
    description:
      'Upper-body horizontal pressing movement maintaining a rigid plank line while lowering chest toward the floor.',
    targetMuscles: ['Pectoralis major', 'Triceps brachii'],
    secondaryMuscles: ['Anterior deltoids', 'Core stabilizers', 'Serratus anterior'],
    requiredEquipment: ['bodyweight'],
    difficulty: 'beginner',
    instructions: [
      'Place hands slightly wider than shoulder-width with straight arms and braced legs.',
      'Lower chest cleanly toward the floor while keeping elbows angled ~45 degrees.',
      'Press evenly back to full elbow extension without sagging at the hips.',
    ],
    coachingTips: [
      'Keep head, torso, and hips aligned cleanly throughout every rep.',
      'Elevate hands on a sturdy bench if floor depth causes lower-back arch.',
    ],
    recommendedCameraOrientation: 'side_profile',
    measurementType: 'repetitions',
    relevantLandmarks: ['left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow', 'left_wrist', 'right_wrist', 'left_hip', 'right_hip', 'left_ankle', 'right_ankle'],
    catalogueAvailable: true,
    demonstrationAvailable: false,
    classifierAvailable: false,
    trackingEngineAvailable: true,
    referenceImage: null,
    referenceMediaUrl: null,
    optional3DAsset: null,
    supportedMetrics: ['planned_elbow_angle_deg', 'planned_valid_repetitions', 'planned_body_line_alignment'],
    safetyConsiderations: [
      'Stop immediately if wrists, shoulders, or lower back feel strained.',
      'Demonstration-only in Phase 5C.1: automatic camera tracking is not yet implemented.',
    ],
  },
  {
    exerciseId: 'forward_lunge',
    exerciseDBId: null,
    exerciseDBSearchName: 'forward lunge',
    displayName: 'Forward Lunge',
    description:
      'Unilateral lower-body step-forward movement training single-leg balance, hip stability, and quadriceps control.',
    targetMuscles: ['Quadriceps', 'Gluteus maximus'],
    secondaryMuscles: ['Hamstrings', 'Hip abductors', 'Calves'],
    requiredEquipment: ['bodyweight'],
    difficulty: 'beginner',
    instructions: [
      'Stand tall with feet hip-width apart and torso upright.',
      'Step one foot forward and lower both knees smoothly toward ~90 degrees.',
      'Push back firmly through the front heel to return to standing.',
    ],
    coachingTips: [
      'Avoid slamming the trailing knee onto hard flooring.',
      'Keep front knee aligned over mid-foot rather than collapsing inward.',
    ],
    recommendedCameraOrientation: 'side_or_45_deg',
    measurementType: 'repetitions',
    relevantLandmarks: ['left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle', 'left_shoulder', 'right_shoulder'],
    catalogueAvailable: true,
    demonstrationAvailable: false,
    classifierAvailable: false,
    trackingEngineAvailable: true,
    referenceImage: null,
    referenceMediaUrl: null,
    optional3DAsset: null,
    supportedMetrics: ['planned_front_knee_angle_deg', 'planned_valid_repetitions', 'planned_torso_stability'],
    safetyConsiderations: [
      'Maintain a clear floor area free of tripping hazards before stepping.',
      'Demonstration-only in Phase 5C.1: automatic camera tracking is not yet implemented.',
    ],
  },
  {
    exerciseId: 'forearm_plank',
    exerciseDBId: null,
    exerciseDBSearchName: 'plank',
    displayName: 'Forearm Plank',
    description:
      'Isometric anti-extension core hold maintaining shoulder-to-ankle alignment on forearms and toes.',
    targetMuscles: ['Transverse abdominis', 'Rectus abdominis'],
    secondaryMuscles: ['Obliques', 'Glutes', 'Shoulder stabilizers'],
    requiredEquipment: ['bodyweight'],
    difficulty: 'beginner',
    instructions: [
      'Rest forearms parallel on the floor with elbows stacked under shoulders.',
      'Extend legs behind you and brace glutes and abdominals.',
      'Hold steady neutral alignment without letting hips sag or pike upward.',
    ],
    coachingTips: [
      'Breathe steadily rather than holding your breath.',
      'Lower onto knees cleanly if lower-back tension builds.',
    ],
    recommendedCameraOrientation: 'side_profile',
    measurementType: 'timed_hold',
    relevantLandmarks: ['left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow', 'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'],
    catalogueAvailable: true,
    demonstrationAvailable: false,
    classifierAvailable: false,
    trackingEngineAvailable: true,
    referenceImage: null,
    referenceMediaUrl: null,
    optional3DAsset: null,
    supportedMetrics: ['planned_hold_duration_ms', 'planned_hip_alignment_deg'],
    safetyConsiderations: [
      'Discontinue hold if lower-back pain or shoulder tingling develops.',
      'Demonstration-only in Phase 5C.1: automatic camera tracking is not yet implemented.',
    ],
  },
  {
    exerciseId: 'jumping_jack',
    exerciseDBId: null,
    exerciseDBSearchName: 'jumping jack',
    displayName: 'Jumping Jack',
    description:
      'Full-body rhythmic aerobic conditioning exercise coordinating lateral foot hops with overhead arm raises.',
    targetMuscles: ['Deltoids', 'Calves', 'Hip abductors'],
    secondaryMuscles: ['Quadriceps', 'Core stabilizers'],
    requiredEquipment: ['bodyweight'],
    difficulty: 'beginner',
    instructions: [
      'Stand upright with arms at sides and feet together.',
      'Jump feet outward while raising both arms overhead cleanly.',
      'Return rhythmically to starting feet-together position with soft knee landings.',
    ],
    coachingTips: [
      'Land softly on balls of feet with slight knee flexion.',
      'Step out one foot at a time for a low-impact alternative.',
    ],
    recommendedCameraOrientation: 'front_facing',
    measurementType: 'repetitions',
    relevantLandmarks: ['left_wrist', 'right_wrist', 'left_shoulder', 'right_shoulder', 'left_hip', 'right_hip', 'left_ankle', 'right_ankle'],
    catalogueAvailable: true,
    demonstrationAvailable: false,
    classifierAvailable: false,
    trackingEngineAvailable: true,
    referenceImage: null,
    referenceMediaUrl: null,
    optional3DAsset: null,
    supportedMetrics: ['planned_arm_abduction_deg', 'planned_valid_repetitions', 'planned_cadence_rpm'],
    safetyConsiderations: [
      'Ensure overhead and lateral clearance before jumping.',
      'Demonstration-only in Phase 5C.1: automatic camera tracking is not yet implemented.',
    ],
  },
  {
    exerciseId: 'high_knees',
    exerciseDBId: null,
    exerciseDBSearchName: 'high knee',
    displayName: 'High Knees',
    description:
      'Dynamic hip-flexion and coordination drill alternating rapid knee drives toward waist height.',
    targetMuscles: ['Hip flexors', 'Quadriceps', 'Calves'],
    secondaryMuscles: ['Core stabilizers', 'Glutes'],
    requiredEquipment: ['bodyweight'],
    difficulty: 'intermediate',
    instructions: [
      'Stand tall with core engaged and elbows bent near ribs.',
      'Drive one knee cleanly toward hip height while balancing on the opposite forefoot.',
      'Alternate sides smoothly at a controlled cadence.',
    ],
    coachingTips: [
      'Keep torso upright instead of leaning backward to raise knees.',
      'Use marching cadence if high-impact hopping feels uncomfortable.',
    ],
    recommendedCameraOrientation: 'front_or_45_deg',
    measurementType: 'repetitions',
    relevantLandmarks: ['left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle', 'left_shoulder', 'right_shoulder'],
    catalogueAvailable: true,
    demonstrationAvailable: false,
    classifierAvailable: false,
    trackingEngineAvailable: true,
    referenceImage: null,
    referenceMediaUrl: null,
    optional3DAsset: null,
    supportedMetrics: ['planned_knee_elevation_ratio', 'planned_valid_repetitions', 'planned_cadence'],
    safetyConsiderations: [
      'Wear supportive footwear or use a shock-absorbing mat when stepping dynamically.',
      'Demonstration-only in Phase 5C.1: automatic camera tracking is not yet implemented.',
    ],
  },
  {
    exerciseId: 'mountain_climber',
    exerciseDBId: null,
    exerciseDBSearchName: 'mountain climber',
    displayName: 'Mountain Climber',
    description:
      'Floor-based core and cardiovascular movement alternating knee drives forward from a straight-arm plank.',
    targetMuscles: ['Rectus abdominis', 'Hip flexors'],
    secondaryMuscles: ['Anterior deltoids', 'Triceps', 'Quadriceps'],
    requiredEquipment: ['bodyweight'],
    difficulty: 'intermediate',
    instructions: [
      'Set up in a straight-arm plank with wrists stacked under shoulders.',
      'Drive one knee smoothly toward chest while keeping hips level.',
      'Switch legs cleanly without bouncing the hips high.',
    ],
    coachingTips: [
      'Keep neck neutral looking slightly ahead of hands.',
      'Slow cadence down if hip stability starts drifting.',
    ],
    recommendedCameraOrientation: 'side_profile',
    measurementType: 'repetitions',
    relevantLandmarks: ['left_shoulder', 'right_shoulder', 'left_wrist', 'right_wrist', 'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'],
    catalogueAvailable: true,
    demonstrationAvailable: false,
    classifierAvailable: false,
    trackingEngineAvailable: true,
    referenceImage: null,
    referenceMediaUrl: null,
    optional3DAsset: null,
    supportedMetrics: ['planned_hip_flexion_deg', 'planned_valid_repetitions', 'planned_torso_levelness'],
    safetyConsiderations: [
      'Stop if wrist discomfort or lower-back sagging occurs.',
      'Demonstration-only in Phase 5C.1: automatic camera tracking is not yet implemented.',
    ],
  },
  {
    exerciseId: 'crunch',
    exerciseDBId: null,
    exerciseDBSearchName: 'crunch',
    displayName: 'Crunch',
    description:
      'Controlled supine abdominal flexion curling shoulder blades off the mat without pulling on the neck.',
    targetMuscles: ['Rectus abdominis'],
    secondaryMuscles: ['Obliques'],
    requiredEquipment: ['bodyweight'],
    difficulty: 'beginner',
    instructions: [
      'Lie on your back with knees bent, feet flat on floor, and fingertips gently behind ears.',
      'Exhale and curl upper back cleanly upward using abdominal contraction.',
      'Lower shoulder blades back under control without yanking your head.',
    ],
    coachingTips: [
      'Keep chin slightly tucked with a fist-width space below chest.',
      'Pause briefly at top contraction before lowering slowly.',
    ],
    recommendedCameraOrientation: 'side_profile',
    measurementType: 'repetitions',
    relevantLandmarks: ['nose', 'left_shoulder', 'right_shoulder', 'left_hip', 'right_hip', 'left_knee', 'right_knee'],
    catalogueAvailable: true,
    demonstrationAvailable: false,
    classifierAvailable: false,
    trackingEngineAvailable: true,
    referenceImage: null,
    referenceMediaUrl: null,
    optional3DAsset: null,
    supportedMetrics: ['planned_trunk_flexion_deg', 'planned_valid_repetitions'],
    safetyConsiderations: [
      'Avoid pulling on the cervical spine; stop if neck or lower-back pain arises.',
      'Demonstration-only in Phase 5C.1: automatic camera tracking is not yet implemented.',
    ],
  },
  {
    exerciseId: 'glute_bridge',
    exerciseDBId: null,
    exerciseDBSearchName: 'glute bridge',
    displayName: 'Glute Bridge',
    description:
      'Supine posterior-chain hip extension driving hips upward until knees, hips, and shoulders form a clean line.',
    targetMuscles: ['Gluteus maximus', 'Hamstrings'],
    secondaryMuscles: ['Erector spinae', 'Core stabilizers'],
    requiredEquipment: ['bodyweight'],
    difficulty: 'beginner',
    instructions: [
      'Lie face-up with knees bent, heels planted comfortably near hips, and arms at sides.',
      'Drive through heels and squeeze glutes to lift hips until torso aligns with thighs.',
      'Lower hips smoothly back toward the floor without over-arching the lower back.',
    ],
    coachingTips: [
      'Finish hip extension through glutes rather than lumbar hyperextension.',
      'Hold 1 second cleanly at lockout before descending.',
    ],
    recommendedCameraOrientation: 'side_profile',
    measurementType: 'repetitions',
    relevantLandmarks: ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'],
    catalogueAvailable: true,
    demonstrationAvailable: false,
    classifierAvailable: false,
    trackingEngineAvailable: true,
    referenceImage: null,
    referenceMediaUrl: null,
    optional3DAsset: null,
    supportedMetrics: ['planned_hip_extension_deg', 'planned_valid_repetitions'],
    safetyConsiderations: [
      'Stop if cramping occurs in hamstrings or discomfort in lower spine.',
      'Demonstration-only in Phase 5C.1: automatic camera tracking is not yet implemented.',
    ],
  },
  {
    exerciseId: 'calf_raise',
    exerciseDBId: null,
    exerciseDBSearchName: 'calf raise',
    displayName: 'Calf Raise',
    description:
      'Standing ankle plantarflexion rising cleanly onto balls of feet and lowering slowly with full ankle range.',
    targetMuscles: ['Gastrocnemius', 'Soleus'],
    secondaryMuscles: ['Foot intrinsic stabilizers'],
    requiredEquipment: ['bodyweight'],
    difficulty: 'beginner',
    instructions: [
      'Stand upright with feet hip-width apart near a wall or chair if light balance support is helpful.',
      'Press smoothly up onto the balls of both feet as high as comfortable.',
      'Lower heels slowly back down under full control.',
    ],
    coachingTips: [
      'Avoid bouncing rapidly at the bottom of each repetition.',
      'Keep ankles neutral rather than rolling outward onto pinky toes.',
    ],
    recommendedCameraOrientation: 'side_or_45_deg',
    measurementType: 'repetitions',
    relevantLandmarks: ['left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle', 'left_heel', 'right_heel', 'left_foot_index', 'right_foot_index'],
    catalogueAvailable: true,
    demonstrationAvailable: false,
    classifierAvailable: false,
    trackingEngineAvailable: true,
    referenceImage: null,
    referenceMediaUrl: null,
    optional3DAsset: null,
    supportedMetrics: ['planned_ankle_elevation_ratio', 'planned_valid_repetitions'],
    safetyConsiderations: [
      'Keep balance support nearby if ankle stability feels uncertain.',
      'Demonstration-only in Phase 5C.1: automatic camera tracking is not yet implemented.',
    ],
  },
] as const;

const EXERCISE_BY_ID = new Map<SupportedExerciseId, ExerciseDefinition>(
  EXERCISE_CATALOGUE.map((ex) => [ex.exerciseId, ex]),
);

export function isSupportedExerciseId(id: string): id is SupportedExerciseId {
  return (SUPPORTED_EXERCISE_IDS as readonly string[]).includes(id);
}

export function getExerciseDefinition(id: SupportedExerciseId): ExerciseDefinition {
  const found = EXERCISE_BY_ID.get(id);
  if (!found) {
    throw new Error(`Exercise definition not found for "${id}".`);
  }
  return found;
}

export function tryGetExerciseDefinition(id: string): ExerciseDefinition | null {
  return isSupportedExerciseId(id) ? getExerciseDefinition(id) : null;
}

/**
 * Selects the honest demonstration asset contract for an exercise.
 * Prefers future GLB/GLTF 3D clips when explicitly present, falls back to permitted
 * reference GIF/video/image if enriched cleanly, or returns an explicit `none` placeholder
 * without ever mislabeling a 2D GIF/image as an interactive 3D model.
 */
export function selectExerciseDemoAsset(
  exercise: ExerciseDefinition | {
    exerciseId: SupportedExerciseId;
    recommendedCameraOrientation: ExerciseDefinition['recommendedCameraOrientation'];
    optional3DAsset?: ExerciseDemoAsset | null;
    referenceMediaUrl?: string | null;
    referenceImage?: string | null;
    attribution?: string | null;
  },
): ExerciseDemoAsset {
  if (exercise.optional3DAsset && exercise.optional3DAsset.assetUrl) {
    return exercise.optional3DAsset;
  }

  if (exercise.referenceMediaUrl) {
    const isVideo = /\.(mp4|webm)$/i.test(exercise.referenceMediaUrl);
    return {
      exerciseId: exercise.exerciseId,
      assetType: isVideo ? 'video' : 'gif',
      assetUrl: exercise.referenceMediaUrl,
      animationClipName: null,
      attribution:
        'attribution' in exercise && exercise.attribution
          ? exercise.attribution
          : 'ExerciseDB v1 API (exercisedb.dev) — external demonstration reference only',
      licenceInfo: 'AGPL-3.0 / ExerciseDB non-commercial exploration media',
      playbackSpeed: 1,
      recommendedViewingAngle: exercise.recommendedCameraOrientation,
      isInteractive3D: false,
    };
  }

  if (exercise.referenceImage) {
    return {
      exerciseId: exercise.exerciseId,
      assetType: 'image',
      assetUrl: exercise.referenceImage,
      animationClipName: null,
      attribution:
        'attribution' in exercise && exercise.attribution
          ? exercise.attribution
          : 'ExerciseDB static image reference',
      licenceInfo: 'External exercise reference image',
      playbackSpeed: 1,
      recommendedViewingAngle: exercise.recommendedCameraOrientation,
      isInteractive3D: false,
    };
  }

  return {
    exerciseId: exercise.exerciseId,
    assetType: 'none',
    assetUrl: null,
    animationClipName: null,
    attribution: null,
    licenceInfo: null,
    playbackSpeed: 1,
    recommendedViewingAngle: exercise.recommendedCameraOrientation,
    isInteractive3D: false,
  };
}

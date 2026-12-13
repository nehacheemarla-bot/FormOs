import type { ExerciseCameraOrientation, SupportedExerciseId } from '../../exercises/exerciseTypes.js';

export type AnimationClipName =
  | 'squat'
  | 'push_up'
  | 'forward_lunge'
  | 'forearm_plank'
  | 'jumping_jack'
  | 'high_knees'
  | 'mountain_climber'
  | 'crunch'
  | 'glute_bridge'
  | 'calf_raise';

export interface Exercise3DAssetEntry {
  exerciseId: SupportedExerciseId;
  clipName: AnimationClipName;
  assetPath: string | null;
  source: string;
  licence: string;
  attribution: string;
  availabilityStatus: 'procedural_mannequin_ready';
  recommendedViewingAngle: ExerciseCameraOrientation;
  isHoldReference: boolean;
  disclaimer: string;
}

const PROCEDURAL_DISCLAIMER =
  'Illustrative procedural 3D articulated mannequin movement reference; not an external rigged GLB or medically validated biomechanical model.';

export const EXERCISE_3D_ASSET_MANIFEST: Readonly<Record<SupportedExerciseId, Exercise3DAssetEntry>> = {
  bodyweight_squat: {
    exerciseId: 'bodyweight_squat',
    clipName: 'squat',
    assetPath: null,
    source: 'FORMOS Procedural Articulated 3D Reference',
    licence: 'MIT (FORMOS Project)',
    attribution: 'FORMOS Engineering Team',
    availabilityStatus: 'procedural_mannequin_ready',
    recommendedViewingAngle: 'side_or_45_deg',
    isHoldReference: false,
    disclaimer: PROCEDURAL_DISCLAIMER,
  },
  push_up: {
    exerciseId: 'push_up',
    clipName: 'push_up',
    assetPath: null,
    source: 'FORMOS Procedural Articulated 3D Reference',
    licence: 'MIT (FORMOS Project)',
    attribution: 'FORMOS Engineering Team',
    availabilityStatus: 'procedural_mannequin_ready',
    recommendedViewingAngle: 'side_profile',
    isHoldReference: false,
    disclaimer: PROCEDURAL_DISCLAIMER,
  },
  forward_lunge: {
    exerciseId: 'forward_lunge',
    clipName: 'forward_lunge',
    assetPath: null,
    source: 'FORMOS Procedural Articulated 3D Reference',
    licence: 'MIT (FORMOS Project)',
    attribution: 'FORMOS Engineering Team',
    availabilityStatus: 'procedural_mannequin_ready',
    recommendedViewingAngle: 'side_or_45_deg',
    isHoldReference: false,
    disclaimer: PROCEDURAL_DISCLAIMER,
  },
  forearm_plank: {
    exerciseId: 'forearm_plank',
    clipName: 'forearm_plank',
    assetPath: null,
    source: 'FORMOS Procedural Articulated 3D Reference',
    licence: 'MIT (FORMOS Project)',
    attribution: 'FORMOS Engineering Team',
    availabilityStatus: 'procedural_mannequin_ready',
    recommendedViewingAngle: 'side_profile',
    isHoldReference: true,
    disclaimer: PROCEDURAL_DISCLAIMER,
  },
  jumping_jack: {
    exerciseId: 'jumping_jack',
    clipName: 'jumping_jack',
    assetPath: null,
    source: 'FORMOS Procedural Articulated 3D Reference',
    licence: 'MIT (FORMOS Project)',
    attribution: 'FORMOS Engineering Team',
    availabilityStatus: 'procedural_mannequin_ready',
    recommendedViewingAngle: 'front_facing',
    isHoldReference: false,
    disclaimer: PROCEDURAL_DISCLAIMER,
  },
  high_knees: {
    exerciseId: 'high_knees',
    clipName: 'high_knees',
    assetPath: null,
    source: 'FORMOS Procedural Articulated 3D Reference',
    licence: 'MIT (FORMOS Project)',
    attribution: 'FORMOS Engineering Team',
    availabilityStatus: 'procedural_mannequin_ready',
    recommendedViewingAngle: 'front_or_45_deg',
    isHoldReference: false,
    disclaimer: PROCEDURAL_DISCLAIMER,
  },
  mountain_climber: {
    exerciseId: 'mountain_climber',
    clipName: 'mountain_climber',
    assetPath: null,
    source: 'FORMOS Procedural Articulated 3D Reference',
    licence: 'MIT (FORMOS Project)',
    attribution: 'FORMOS Engineering Team',
    availabilityStatus: 'procedural_mannequin_ready',
    recommendedViewingAngle: 'side_profile',
    isHoldReference: false,
    disclaimer: PROCEDURAL_DISCLAIMER,
  },
  crunch: {
    exerciseId: 'crunch',
    clipName: 'crunch',
    assetPath: null,
    source: 'FORMOS Procedural Articulated 3D Reference',
    licence: 'MIT (FORMOS Project)',
    attribution: 'FORMOS Engineering Team',
    availabilityStatus: 'procedural_mannequin_ready',
    recommendedViewingAngle: 'side_profile',
    isHoldReference: false,
    disclaimer: PROCEDURAL_DISCLAIMER,
  },
  glute_bridge: {
    exerciseId: 'glute_bridge',
    clipName: 'glute_bridge',
    assetPath: null,
    source: 'FORMOS Procedural Articulated 3D Reference',
    licence: 'MIT (FORMOS Project)',
    attribution: 'FORMOS Engineering Team',
    availabilityStatus: 'procedural_mannequin_ready',
    recommendedViewingAngle: 'side_profile',
    isHoldReference: false,
    disclaimer: PROCEDURAL_DISCLAIMER,
  },
  calf_raise: {
    exerciseId: 'calf_raise',
    clipName: 'calf_raise',
    assetPath: null,
    source: 'FORMOS Procedural Articulated 3D Reference',
    licence: 'MIT (FORMOS Project)',
    attribution: 'FORMOS Engineering Team',
    availabilityStatus: 'procedural_mannequin_ready',
    recommendedViewingAngle: 'side_or_45_deg',
    isHoldReference: false,
    disclaimer: PROCEDURAL_DISCLAIMER,
  },
};

export function getExercise3DAssetEntry(exerciseId: SupportedExerciseId): Exercise3DAssetEntry {
  return EXERCISE_3D_ASSET_MANIFEST[exerciseId];
}

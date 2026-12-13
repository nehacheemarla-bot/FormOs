# FORMOS — Phase 5C.1 Multi-Exercise Architecture

## 1. Design Principles
- **Incremental, Zero-Rewrite Expansion**: Preserve singleton `AppRuntimeProvider`, Zustand `useAppStore`, all 21 Gemini agent tools, and the verified deterministic `SquatEngine`.
- **Clear Separation of Concerns**:
  - **Catalogue Availability** (`src/exercises/exerciseRegistry.ts`): All 10 supported exercises are inspectable with instructions, target muscles, camera guidance, and safety disclosures.
  - **Demonstration Availability** (`ExerciseDemoAsset`, `selectExerciseDemoAsset`): External 2D GIF/image/video references are never labeled interactive 3D models; optional `glb_animation`/`gltf_animation` slots prepare Phase 5C.5.
  - **Classifier Availability** (`src/ml/exerciseRecognitionTypes.ts`): Contracts for future Phase 5C.3 recognition (`classifierAvailable: false` in 5C.1).
  - **Tracking Engine Availability** (`ExerciseEngineRegistry`): Explicitly tracks whether a deterministic repetition/hold engine exists (`bodyweight_squat` only in 5C.1). Unsupported exercises never silently fall back to `SquatEngine`.

## 2. Core Contracts
- **`ExerciseTrackingEngine` (`src/engines/exerciseEngineTypes.ts`)**: Shared interface unifying `exerciseId`, `processFrame`, `pause`, `resume`, `handleTrackingLoss`, `stopTracking`, `reset`, `validRepEvents`, `incompleteRepEvents`, `holdDurationMs`, exercise-specific `measurements`, and `coachingCandidates`.
- **`SquatExerciseTrackingAdapter` (`src/engines/exerciseEngineRegistry.ts`)**: Wraps `SquatEngine` without altering squat thresholds or smoothing constants.
- **Coaching History Compatibility (`src/engines/coachingTypes.ts`, `src/services/workoutStorage.ts`)**: Optional `exerciseId`, `repIndex`, `triggeringMetric`, `visualDeliveryStatus`, and `spokenDeliveryStatus` fields prepare Phase 5C.6 coaching logs while remaining 100% backward-compatible with stored Phase 2–5B squat records.
- **Legacy Session Migration (`migrateLegacyWorkoutSession`, `computePersonalRecord`)**: Legacy sessions missing `exerciseId` transparently resolve to `'bodyweight_squat'` without modifying existing `localStorage` data, and PR computation filters strictly by `exerciseId`.

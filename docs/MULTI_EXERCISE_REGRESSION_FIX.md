# FORMOS Phase 5C.6B — Multi-Exercise Training Profile Regression Fix

## 1. Root Cause Analysis
After Phase 5C.4 enabled live workouts across all 10 registered exercises (`src/services/workoutStorage.ts` saves non-squat sessions with `workoutType: exerciseId` and `exerciseId`), the Overview and Progress screens surfaced:
- UI heading: `Backend profile service unreachable`
- Server message: `sessions.0.workoutType: Invalid input: expected "squat"`

Inspection of the request lifecycle confirmed:
1. `server/trainingProfileTypes.ts` still validated `workoutType: z.enum(['squat'])` on `StoredSessionInputSchema`, `ExerciseSummaryEntrySchema`, `ExerciseHistoryEntrySchema`, and `TrainingNoteEntrySchema`, and lacked optional `exerciseId`, `measurementType`, `validHoldDurationMs`, and `holdTargetSeconds`.
2. `server/trainingProfileRepository.ts` rejected `validReps <= 0`, which caused valid timed-hold sessions (`forearm_plank` with `validHoldDurationMs > 0`) to be downgraded to `incomplete`, and did not scope `averageDepth` strictly to `bodyweight_squat`.
3. `src/features/profile/trainingProfileClient.ts` threw generic `Error` objects on HTTP `400` validation failures, which `OverviewPage.tsx`, `ProgressPage.tsx`, and `AdaptiveCoachingPage.tsx` rendered under `"Backend profile service unreachable"` / `"unavailable"` titles.

## 2. Schema, Repository & Analytics Fixes
- **Authoritative Exercise Contract (`server/trainingProfileTypes.ts`, `server/trainingProfileRepository.ts`)**:
  - `WorkoutTypeSchema` accepts legacy `'squat'` and all 10 `SUPPORTED_EXERCISE_IDS` (`bodyweight_squat`, `push_up`, `forward_lunge`, `forearm_plank`, `jumping_jack`, `high_knees`, `mountain_climber`, `crunch`, `glute_bridge`, `calf_raise`).
  - Unknown exercise identifiers (e.g., `'unknown_exercise'`) continue failing strict Zod validation with HTTP `400 INVALID_REQUEST`.
  - Preserves existing `workoutType: 'squat'` semantics on legacy squat records without mutating or deleting any stored `localStorage` data.
- **Separated Rep vs Timed-Hold Analytics (`server/trainingProfileAnalyzer.ts`, `server/recommendationEngine.ts`)**:
  - Timed holds (`forearm_plank`, `measurementType: 'timed_hold'`) aggregate separately into `overview.totalValidHoldSec`, `overview.timedHoldSessionsCount`, exercise-specific hold summaries (`bestHoldSec`, `totalValidHoldSec`), and `'longest_hold_sec'` PR milestones — never mixing seconds into repetition totals or averages.
  - `averageDepth`, `bestSquatDepth`, and `depthTrend` evaluate `bodyweight_squat` sessions only.
  - `generateWorkoutRecommendation()` evaluates Bodyweight Squat progression rules only; for non-squat-only histories, returns `insufficient_data` with `supportingEvidence.adaptive_model_scope = 'bodyweight_squat_only'` rather than fabricating push-up or plank target recommendations.
- **Distinct API Error Classification (`src/features/profile/trainingProfileClient.ts`)**:
  - Introduces `TrainingProfileApiError` and `classifyTrainingProfileError` distinguishing:
    - `network_error`
    - `backend_unavailable`
    - `validation_error`
    - `invalid_workout_record`
    - `unsupported_exercise_analysis`
    - `insufficient_history`
    - `server_error`
  - UI banners show concise actionable messages while routing raw field paths/details to the `AppStore` diagnostics log (`Advanced Developer Diagnostics`), and `Overview`, `Progress`, `History`, `Records`, and `Memory` remain accessible offline.

## 3. Product Copy & Session Rendering Cleanup
- Updated stale squat-only marketing/voice/error copy across `OverviewPage.tsx`, `AITrainerPage.tsx`, `LandingPage.tsx`, `OnboardingPage.tsx`, `ProgressPage.tsx`, `WorkoutHistoryPage.tsx`, `RestRecoveryPage.tsx`, `WorkoutPlannerPage.tsx`, `SettingsPage.tsx`, `CameraViewport.tsx`, and `server/voiceSocket.ts`.
- Preserved honest squat-only scope labels where behavior genuinely remains squat-specific (`CoachingVerificationPage.tsx` tempo verification & `AdaptiveCoachingPage.tsx` adaptive target modeling).
- Updated Overview recent sessions and Workout History items to display real exercise names and hold seconds (`38.0s hold`) vs repetition counts (`14 reps`).

## 4. Verification Summary
- Automated regression suite (`tests/phase5c7.regressionAndDiagnostics.test.ts` + all prior 26 suites): `27 passed (27)` files, `230 passed (230)` tests.
- Live backend verification (`POST http://localhost:5173/api/training-profile/analyze` with legacy `'squat'`, `'push_up'`, and `'forearm_plank'` hold): returned HTTP `200` (`analyzed=3`, `reps=24`, `holdSec=38`, `exercises=3`); `'unknown_exercise'` returned HTTP `400`.

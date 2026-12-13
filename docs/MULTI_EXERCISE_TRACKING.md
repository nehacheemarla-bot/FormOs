# FORMOS — Multi-Exercise Deterministic Tracking Architecture (Phase 5C.4)

All ten catalogue exercises implement `ExerciseTrackingEngine` (`src/engines/exerciseEngineTypes.ts`) and are registered into `defaultExerciseEngineRegistry` (`src/engines/exerciseEngineRegistry.ts`), ensuring only one active engine runs at a time inside `AppRuntimeProvider` cleanly isolated from sibling exercises.

| # | Exercise ID | Engine Class / Module | Measurement Type | Key Tracked Biomechanical Metrics |
|---|---|---|---|---|
| 1 | `bodyweight_squat` | `SquatExerciseTrackingAdapter` (`squatEngine.ts`) | `repetitions` | Knee angle, depth proxy, torso lean, tempo |
| 2 | `push_up` | `PushUpEngine` (`pushUpEngine.ts`) | `repetitions` | Bilateral elbow flexion, shoulder-hip-ankle line deviation |
| 3 | `forward_lunge` | `LungeEngine` (`lungeEngine.ts`) | `repetitions` | Minimum knee flexion, torso inclination, separate `leftReps` / `rightReps` |
| 4 | `forearm_plank` | `PlankEngine` (`plankEngine.ts`) | `timed_hold` | Horizontal torso angle, body-line alignment deviation, `holdDurationMs` |
| 5 | `jumping_jack` | `JumpingJackEngine` (`jumpingJackEngine.ts`) | `repetitions` | Torso-normalized wrist elevation & ankle separation |
| 6 | `high_knees` | `HighKneesEngine` (`highKneesEngine.ts`) | `repetitions` | Normalized left/right knee lift height rel hips (`leftReps` / `rightReps`) |
| 7 | `mountain_climber` | `MountainClimberEngine` (`mountainClimberEngine.ts`) | `repetitions` | Plank torso gate + alternating hip flexion knee drives |
| 8 | `crunch` | `CrunchEngine` (`crunchEngine.ts`) | `repetitions` | Torso-to-thigh hip flexion angle (head motion ignored) |
| 9 | `glute_bridge` | `GluteBridgeEngine` (`gluteBridgeEngine.ts`) | `repetitions` | Shoulder-hip-knee hip extension angle with hysteresis |
| 10 | `calf_raise` | `CalfRaiseEngine` (`calfRaiseEngine.ts`) | `repetitions` | Strict foot visibility gate + normalized heel-to-toe elevation delta |

Live execution is accessible directly via `/live?exercise=<id>` inside a single reusable `LiveSessionPage` container.

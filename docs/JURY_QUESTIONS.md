# FORMOS — Tough Jury Question & Answer Bank (78 Questions)

**Purpose:** Exhaustive technical and strategic defense across all 12 jury inquiry categories.  
**Rule:** Zero invented metrics. Every threshold, count, and honest limitation matches the verified repository.

---

## Category 1 — Product, Competitors & Originality (Q1–Q7)

**Q1. What actually makes FORMOS different from free YouTube workouts or paid fitness apps?**  
YouTube videos and standard workout logs are passive — they cannot inspect whether your squat knee angle reached depth (`<= 120°`) or whether your torso leaned dangerously (`> 42°`). FORMOS observes posture locally via MediaPipe, runs 10 deterministic exercise engines, overlays 3D form guidance, and supports hands-free tool-validated voice coaching.

**Q2. Are you claiming FORMOS is the world's first AI fitness trainer?**  
No. Pose-based fitness apps and commercial smart mirrors already exist. FORMOS's contribution is its strict hybrid architecture: client-side deterministic biomechanical engines paired with schema-validated, confirmation-gated Gemini Live agentic orchestration and measurable `3+3` squat tempo verification inside a standard browser webcam setup.

**Q3. How does FORMOS compare to Peloton Guide, Tempo, or Apple Fitness+?**  
Those commercial products require proprietary hardware, cameras, or closed subscriptions. FORMOS runs in a standard web browser with an ordinary laptop webcam, executes all video inference client-side (`0` cloud video GPU bandwidth), and exposes transparent thresholds and open schema contracts.

**Q4. Why not just show users a mirror and ask them to count reps themselves?**  
Looking into a mirror sideways while squatting or turning your neck toward a screen mid-plank distorts cervical/thoracic posture and leads to miscounting shallow reps. FORMOS measures exact joint angles, rejects incomplete reps, and delivers spoken cues without requiring eye contact with the screen.

**Q5. Who is the primary target user right now?**  
Self-guided bodyweight exercisers training at home without a human coach, beginners learning consistent depth and cadence across foundational movements, and hands-free trainees who benefit from voice-managed rest timers and persistent preference memory.

**Q6. What happens if a user only wants timers and manual logs without a camera?**  
FORMOS degrades gracefully: manual controls (`start_workout`, `pause_workout`, `complete_workout`, rest timers), ExerciseDB/local catalogue browsing, 3D animations, history reports, and Trainer Memory all remain functional without an active camera or Gemini session.

**Q7. Why build 10 exercises instead of perfecting only squats?**  
Squat-only prototypes feel like narrow demos. Building the `ExerciseTrackingEngine` interface and `ExerciseEngineRegistry` across 10 exercises (including timed holds like `forearm_plank` and bilateral/alternating engines like `forward_lunge` and `mountain_climber`) proved the architecture generalizes across rep-based and hold-based biomechanics.

---

## Category 2 — Custom ML Pipeline, Dataset & Accuracy (Q8–Q15)

**Q8. Is your custom Random Forest exercise classifier currently trained and running in live workouts?**  
No. Training is explicitly blocked (`MODEL_TRAINING_BLOCKED_NO_REAL_DATA`) because `ml/datasets/raw/` currently contains **zero** genuine consented participant recordings (`0` clips). We deliberately refused to train or claim accuracy on synthetic mock data.

**Q9. Why build a custom ML pipeline at all if the 10 deterministic engines already work?**  
Deterministic engines currently require the user to select their exercise explicitly (`select_exercise`). The planned 12-class Random Forest classifier (`10` exercises + `idle` + `unknown`) is designed to passively *recognize* which movement a user begins performing and filter out unrelated non-workout motion via confidence gating (`0.72` minimum probability across `3` windows).

**Q10. Why Random Forest instead of an LSTM, Transformer, or end-to-end video CNN?**  
Working on normalized kinematic features (`118` features over `2000ms` windows) lets a shallow, depth-bounded Random Forest (`n_estimators=100`, `max_depth=12`, `min_samples_leaf=2`) achieve explainability, fast CPU training, small JSON export size, and deterministic browser-side inference without shipping TensorFlow/PyTorch runtimes into the client bundle.

**Q11. How do you prevent data leakage when evaluating multi-rep recordings from one person?**  
Our Python training script (`ml/scripts/train_exercise_classifier.py`) uses `LeaveOneGroupOut` cross-validation grouped strictly by `participantId`. Windows from the same user or clip are never split between train and test folds.

**Q12. How do you guarantee the TypeScript browser inference matches Python scikit-learn training?**  
Both `src/ml/` and `ml/scripts/pose_features.py` implement the exact same `21` base features and `118`-element feature ordering, and `ml/scripts/test_ml_pipeline.py` verifies JS/Python prediction parity within `1e-5` tolerance (`6/6` Python tests passing).

**Q13. What does your `"unknown"` class cover, and does it guarantee catching every out-of-distribution motion?**  
The `"unknown"` class is designed for non-target movements outside the 10-exercise set, combined with `"idle"` for stationary standing/resting. Because `"unknown"` cannot exhaustively cover every conceivable human motion, we pair it with probability confidence thresholding (`0.72`) and 3-window stability smoothing rather than trusting softmax argmax blindly.

**Q14. How will you collect genuine dataset clips safely and ethically?**  
Via `/diagnostics/dataset`, which enforces an explicit consent dialog (`DATASET_CONSENT_VERSION`), requires anonymous `participantId` labels, collects only landmark coordinates (no video frames, audio, names, or emails), isolates clips under `formos.ml_dataset.v1`, and validates frame ratios before export.

**Q15. Can dataset recordings accidentally inflate personal records or workout reports?**  
No. Dataset collection is explicitly blocked during an active workout and saves solely to `formos.ml_dataset.v1`, completely isolated from `formos.workout_sessions.v1`.

---

## Category 3 — Computer Vision, MediaPipe & Joint-Angle Math (Q16–Q23)

**Q16. Which exact MediaPipe model do you use and where is it hosted?**  
We use MediaPipe Pose Landmarker (`@mediapipe/tasks-vision`) loading `/models/pose_landmarker_lite.task` and WASM binaries from local `/wasm` (`public/wasm`), configured in `'VIDEO'` running mode with `numPoses: 1` and `0.5` detection/presence/tracking confidences (`GPU` delegate with automatic `CPU` fallback).

**Q17. Why use `world_3d` landmarks over raw 2D image coordinates — and what happens when 3D isn't finite?**  
MediaPipe's `worldLandmarks` approximate metric 3D coordinates around the hip midpoint, avoiding pixel aspect-ratio distortion. In `poseGeometry.ts`, `getPoint` uses `worldLandmarks` when finite and visible, and otherwise falls back cleanly to `image_2d` scaled by `imageAspectRatio` (`x * imageAspectRatio`, `y`, `z: 0`) so screen shape never warps dot-product angles.

**Q18. Walk me through the exact math behind your joint angles.**  
Given three landmarks $A, B, C$ centered at vertex $B$, `computeAngleDeg(a, b, c)` builds vectors $\vec{u} = A - B$ and $\vec{v} = C - B$, computes $\vec{u}\cdot\vec{v} / (\|\vec{u}\|\|\vec{v}\|)$, clamps the cosine to $[-1, 1]$ to avoid floating-point `NaN`s, takes $\arccos$, and converts radians to degrees (`0°–180°`).

**Q19. How do you filter out landmark jitter so a single noisy frame doesn't trigger a false rep?**  
Two defenses work together: (1) per-landmark visibility checks (`DEFAULT_MIN_VISIBILITY = 0.45`) reject occluded/low-confidence frames, and (2) an Exponential Moving Average (`ema`, e.g., `smoothingAlpha = 0.35` on squats) smooths angle trajectories before evaluating state transitions.

**Q20. Explain hysteresis in your finite-state machines.**  
In `SquatEngine`, descending past `120°` enters `bottom`, whereas exiting `bottom` requires extending back past `120° + 8° = 128°` (`bottomExitHysteresisDeg`). That `8°` deadband prevents trembling right at `120°` from flickering rapidly between `descending`, `bottom`, and `ascending`.

**Q21. What happens when a user temporarily steps out of frame mid-squat?**  
During active reps, temporary loss of visibility triggers a `600ms` tracking grace window (`temporaryTrackingGraceMs`). If landmarks return in time, active rep timers shift (`shiftActiveRepTimers`) to pause duration clocks; if tracking remains lost, the rep cancels safely rather than recording junk timing, and camera disconnection auto-pauses the workout.

**Q22. Why require explicit camera orientation recommendations (e.g., side vs front)?**  
2D/projected hip-knee-ankle flexion for squats and push-ups is easiest to resolve in profile (`45°–90°` side angle), whereas jumping jacks require full coronal arm/foot spread facing front (`front` orientation). Each `ExerciseMetadata` entry explicitly declares `recommendedOrientation` to guide the user upfront.

**Q23. Does MediaPipe see age, gender, clothing, or facial identity?**  
Only as raw browser video frames rendered locally to the user's own screen and discarded immediately after inference. Neither workout logs nor ML dataset clips retain video pixels or images, though we openly acknowledge skeleton trajectories remain biometric data if exported.

---

## Category 4 — Ten Exercise Engines & Biomechanics (Q24–Q33)

**Q24. How many exercise tracking engines exist, and are any sharing fake squat code?**  
All **10** exercises have distinct dedicated engine implementations under `src/engines/` registered in `ExerciseEngineRegistry` (`bodyweight_squat`, `push_up`, `forward_lunge`, `forearm_plank`, `jumping_jack`, `high_knees`, `mountain_climber`, `crunch`, `glute_bridge`, `calf_raise`). Unsupported exercises throw/reject explicitly rather than silently falling back to squats.

**Q25. Explain exact Squat completion and depth thresholds.**  
Standing starts near `>= 160°` (`3` calibration frames), descent triggers below `150°`, bottom requires `<= 120°` plus at least `0.04` normalized vertical hip displacement, return completes at `>= 155°`–`160°` (`standingReturnKneeAngleDeg`), minimum rep duration is `700ms`, and post-rep cooldown is `500ms`. Depth grades: `shallow (> 105°)`, `moderate (85°–105°)`, `deep (<= 85°)`.

**Q26. How do you detect incomplete reps without discouraging users?**  
If a user descends past `150°` and returns upright without ever reaching `120°` (and valid duration), `SquatEngine` classifies it as an incomplete rep (`incompleteReps++`), keeps `repCount` unchanged, and emits an actionable coaching candidate (e.g., *"Lower deeper into the bottom position"*).

**Q27. Why is Forearm Plank completely different from the other nine engines?**  
Plank is an isometric `timed_hold` rather than cyclical repetition. `PlankEngine` tracks alignment states (`setup -> holding -> misaligned -> low_confidence`), checking torso/hip alignment (`145°–180°`) and shoulder-elbow support angles; it accumulates `holdSeconds` **only** while posture is actively `holding`, pausing time accumulation if hips sag or landmarks drop.

**Q28. How do Push-Up and Crunch differ biomechanically in your code?**  
`PushUpEngine` tracks elbow flexion (`top >= 150°`, `descent < 140°`, `bottom <= 105°`) alongside hip alignment (`>= 140°` to warn on hip sag), whereas `CrunchEngine` evaluates hip/trunk curl angles (`open >= 120°`, `curling < 110°`, `peak <= 92°` to encourage clean flexion without rushing).

**Q29. How do Forward Lunge, High Knees, and Mountain Climber handle left/right limbs?**  
`LungeEngine` monitors whichever knee flexes deeper (`minKnee`) against strict stride balance (`frontKneeMax <= 110°`), `HighKneesEngine` alternates left/right peak knee lift detection (`kneeLiftAngleDeg <= 105°`), and `MountainClimberEngine` tracks alternating drive cycles in prone horizontal posture (`torsoHorizontalMaxSlope`).

**Q30. How does Jumping Jack validate coordination rather than just arms or feet alone?**  
`JumpingJackEngine` requires synchronized upper-and-lower abduction: shoulder abduction (`>= 125°` open) **paired** with ankle spread relative to hip width (`>= 1.65x`), returning cleanly below `<= 45°` arms and `<= 1.25x` stance (`minRepDurationMs: 450ms`).

**Q31. How do Glute Bridge and Calf Raise avoid false jitter counts?**  
`GluteBridgeEngine` tracks hip extension (`start <= 125°`, `top >= 158°` with `200ms` minimal hold confirmation so jerky pelvis bounces don't count); `CalfRaiseEngine` compares ankle-heel vertical rise normalized by shin length (`>= 0.08` rise peak vs `<= 0.03` return) requiring visible calves/feet (`>= 0.45`).

**Q32. What is the biggest limitation across all 10 engines right now?**  
All 10 engines pass unit/synthetic landmark sequence tests (`src/engines/*.test.ts`), **but `0/10` have completed full physical human webcam E2E sign-off in Chrome**. Side occlusion (especially on floor exercises like planks, crunches, and mountain climbers depending on laptop webcam height) still requires empirical calibration during physical testing.

**Q33. Why use `SquatExerciseTrackingAdapter` rather than rewriting `SquatEngine` from scratch?**  
`SquatEngine` already had deep, unit-tested Phase 2–3E behavior (`baseline`, torso inclination, valgus knee width checks, verification timing). Wrapping it via `SquatExerciseTrackingAdapter` satisfied `ExerciseTrackingEngine` cleanly with zero risk of breaking legacy squat regressions.

---

## Category 5 — Gemini Live, Voice Pipeline & 25 Agent Tools (Q34–Q42)

**Q34. Why proxy Gemini Live through a Node WebSocket (`server/voiceSocket.ts`) instead of calling Gemini straight from React?**  
Calling directly from React would expose `GEMINI_API_KEYS` inside browser network traffic and source bundles. Proxying through Node keeps keys strictly server-side while forwarding binary/structured audio frames cleanly over `/api/voice/ws`.

**Q35. How does bidirectional audio capture and playback stay crisp without freezing the UI?**  
`voiceAudioClient.ts` uses a dedicated Web Audio `AudioWorkletProcessor` to capture and downsample mic audio to `16 kHz` Int16 PCM (`audio/pcm;rate=16000`), streams base64/binary chunks to `/api/voice/ws`, and schedules incoming Gemini `24 kHz` PCM16 chunks onto an `AudioContext` queue (`TOOL_CALL_TIMEOUT_MS = 8000`).

**Q36. Can Gemini Live interrupt itself or avoid feedback loops with computer speakers?**  
Yes, Gemini Live natively supports interruption events (`interrupted`), clearing queued playback audio when the user speaks over it, and browser `getUserMedia` requests standard echo cancellation alongside spoken-cue priority cooldowns to minimize self-triggering loops.

**Q37. How does Gemini know my current rep count or exercise without looking at my webcam?**  
`WorkoutContextBridge` serializes a compact live snapshot (state, exercise ID, reps/hold time, camera/tracking confidence, rest remaining, recent form cues, and confirmed Trainer Memory items) into Gemini's session context periodically (`1s` cadence during active movement and immediately on phase transitions).

**Q38. Walk me through how all 25 agent tools are prevented from hallucinating bad inputs or unsafe actions.**  
Every incoming Gemini `functionCall` must exist in `REGISTERED_TOOL_NAMES` (`25` tools matching `FORMOS_FUNCTION_DECLARATIONS`), pass strict `Zod` schema validation (`ToolArgumentSchemas`), respect workout state locks (e.g., `WORKOUT_ACTIVE_TARGET_LOCKED`), clear `ConfirmationGate` if dangerous, and execute via `ActionExecutor` against authoritative store actions.

**Q39. Which tools require user confirmation and why?**  
Nine tools always require confirmation (`start_workout`, `complete_workout`, `cancel_workout`, `approve_recommendation`, `dismiss_recommendation`, `confirm_trainer_preference`, `update_trainer_preference`, `delete_trainer_preference`, `clear_trainer_memory`), plus `select_exercise` conditionally requires confirmation if an active set already has logged reps/hold progress. They prevent misheard speech from wiping data or ending workouts prematurely.

**Q40. What happens if Gemini emits the exact same `toolCallId` twice during a glitch or reconnect?**  
`ActionExecutor` / voice handling deduplicates `toolCallId`s and confirmations expire automatically after `30 seconds` (and are single-use), preventing replay attacks or double rep/session writes.

**Q41. Why keep Gemini Live at `gemini-3.8-live` and voice `"Puck"` in `.env.example`, and what happens if that model name changes or returns errors?**  
Configurable `GEMINI_LIVE_MODEL` and `GEMINI_LIVE_VOICE` env vars avoid hardcoding model strings in frontend code. If a model/auth check fails (`401`/`403`/`API_KEY_INVALID`), the backend surfaces an explicit readable status banner and triggers `GeminiKeyPool` or graceful voice-offline fallback.

**Q42. How can a voice command verify or read coaching verification results without modifying them?**  
`get_latest_coaching_verification` is strictly read-only (`requiresConfirmation: false`, read-only inspection) — Gemini can summarize your `3+3` baseline vs post-cue consistency metrics verbally, without any ability to alter stored verification numbers.

---

## Category 6 — Multi-Key Failover & API Resilience (Q43–Q47)

**Q43. Explain `GeminiKeyPool` — are you trying to bypass Google rate limits by rotating keys?**  
**Explicitly no.** `GeminiKeyPool` respects HTTP `429` / quota exhaustion and honors `Retry-After` cooldowns without spinning across keys to evade project limits. Rotation is strictly bounded failover for recoverable *credential-specific* errors (such as a revoked or misconfigured key in `GEMINI_API_KEYS`) so a live demo or user session can recover without server restart.

**Q44. What happens if every key in `GEMINI_API_KEYS` fails authorization (like an expired quota/invalid keys)?**  
`GeminiKeyPool` reaches bounded exhaustion, exits cleanly without infinite retry loops, transitions voice status to an explicit readable error (`"All configured Gemini API credentials failed authorization. Voice AI is offline..."`), and keeps MediaPipe CV tracking, manual workout buttons, and `speechSynthesis` coaching running normally.

**Q45. During key failover reconnect, is my current rep count or workout timer lost?**  
No. All workout state lives locally in the authoritative Zustand store inside `AppRuntimeProvider`, independent of WebSocket lifetime. On reconnect, `WorkoutContextBridge` simply pushes the latest context snapshot cleanly.

**Q46. Why did Overview previously show `"Backend profile service unreachable"` on multi-exercise sessions, and how was it fixed?**  
In Phase 5C.6B, a legacy `workoutType: "squat"` schema rejected multi-exercise payloads (`400`), and the UI mislabeled validation errors as network unreachable. We updated the schema cleanly for all 10 IDs + backward compatibility for legacy squat sessions, separated timed-hold seconds from rep totals, and separated network errors from validation failures.

**Q47. Does ExerciseDB failure ever stop someone from starting a workout?**  
Never. `server/exerciseDbService.ts` caches valid API responses with bounded requests and automatically falls back to our curated 10-exercise offline TypeScript registry (`exerciseRegistry.ts`) whenever ExerciseDB credentials are missing or unreachable.

---

## Category 7 — 3D Animations & UI Architecture (Q48–Q52)

**Q48. Why use procedural Three.js skeletal animations instead of bundled `.glb` motion-capture files or ExerciseDB GIFs?**  
First, ExerciseDB media carries external AGPL/non-commercial terms that complicate redistribution and offline caching. Second, bundling 10 large `.glb` assets bloats initial page load. Procedural Three.js rigs inside a lazy-loaded chunk (`vendor-three` `930.92 kB` chunk loaded only on 3D views) keep main bundle size at `509.53 kB` (`117.74 kB` gzip) while allowing deterministic joint-angle sync and multi-angle camera controls (`front`/`side`/orbit).

**Q49. Does Three.js slow down MediaPipe inference during live workouts?**  
3D animations are primarily previewed in the exercise library/modal and kept cleanly separated from the high-FPS `/live` pose detection loop, with WebGL error boundaries isolating any GPU hiccup from crashing the workout state machine.

**Q50. Why is `AppRuntimeProvider` a singleton above all 17 routes?**  
Navigating from `/live` to `/rest` or `/coaching/verification` in a standard page-mounted architecture would tear down the webcam `MediaStream`, reinitialize MediaPipe WASM, and kill the Gemini WebSocket mid-session. Mounting `AppRuntimeProvider` + `RuntimeRegistry` at the root guarantees continuous hardware leases and zero dropped workouts across navigation.

**Q51. Why add a dedicated `/diagnostics` and `/diagnostics/dataset` area separate from the main flow?**  
In Phase 5C.7, judges/testers needed developer inspection (live `WorkoutContext` JSON, MediaPipe telemetry, dataset recorder) without cluttering the dark `#0F1115` + `#C7F950` everyday athlete experience on Overview, Planner, and Live Workout.

**Q52. What happens when a user hits browser refresh mid-workout vs after completing a workout?**  
Active in-progress transient states stay safely in memory during SPA route navigation (and completed sessions persist cleanly to `localStorage` once ended cleanly via `localStorage` adapter); browser refresh resets live hardware streams intentionally rather than leaving dangling camera locks.

---

## Category 8 — Coaching Engine, Feedback History & Verification (Q53–Q60)

**Q53. How does `CoachingDecisionEngine` avoid overwhelming users with overlapping audio cues?**  
It enforces strict event priority (Safety/Tracking loss > Form correction > Pacing/Encouragement), a `2000ms` default per-cue cooldown (`feedbackCooldownMs`), duplicate-cue suppression within active windows, and an immediate pause when tracking confidence fails.

**Q54. What happens to spoken coaching if Gemini Live is disconnected or muted?**  
`VoiceCoachingDispatcher` routes priority coaching to Gemini Live when active and seamlessly falls back to browser Web Speech API (`window.speechSynthesis`) when Gemini voice is offline — unless explicitly disabled — ensuring visual + optional spoken guidance survives offline mode.

**Q55. Explain Phase 3E Coaching Verification — how do you test whether coaching actually helped?**  
When a coaching cue is delivered mid-workout, `CoachingVerificationEngine` marks a boundary (`3` valid pre-cue baseline squat reps vs `3` valid post-cue squat reps), computing mean repetition duration and **population standard deviation** ($\sigma = \sqrt{\frac{1}{N}\sum(x_i - \mu)^2}$) for each window.

**Q56. Does an `"improved"` tempo consistency result prove that FORMOS medically cured someone's squat form?**  
**Definitely not.** We explicitly report it as an *observed tempo variability change* between 3-rep windows, never claiming clinical causality or automatic multi-factor form perfection. And if fewer than `3` valid reps exist on either side (or tracking interrupts), it strictly outputs `insufficient_data` / `interrupted`.

**Q57. Does Coaching Verification work for push-ups or planks right now?**  
No — we state transparently that Phase 3E `3+3` tempo verification is **squat-specific today** (`bodyweight_squat`). Other exercises receive full deterministic visual/spoken coaching and persistent feedback history logs without unverified `3+3` scoring.

**Q58. How does Adaptive Progression (`Phase 3D.2`) decide when to suggest higher target reps, and why is it locked during active sets?**  
It inspects completed, eligible squat history (`>= 3` eligible sessions), checks completion rate and tempo stability, and emits confidence-tagged recommendations. `WORKOUT_ACTIVE_TARGET_LOCKED` prevents approving or altering target reps while a set is actively `active`, `paused`, or `resting` so historical targets aren't corrupted mid-workout.

**Q59. What stops a dismissed recommendation from nagging the user immediately again?**  
`recommendationAnalytics.ts` & `recommendationStorage.ts` track dismissal timestamps and apply duplicate dismissal suppression while automatically superseding stale targets when newer training profile patterns emerge.

**Q60. How is Trainer Memory implemented — is it vector RAG or LLM weight fine-tuning?**  
Neither — it uses structured, schema-validated `localStorage` (`formos.trainer_memory.v1`) across **7 explicit categories** (`fitness_goal`, `experience_level`, `equipment`, `preferred_workout_duration_min`, `preferred_rest_duration_sec`, `coaching_style`, `coaching_frequency`), complete with source timestamps, pending suggestion confirmation, and direct UI editing/deletion.

---

## Category 9 — Privacy, Safety & Ethics (Q61–Q66)

**Q61. Are you storing or uploading users' webcam footage to the cloud?**  
No. Raw webcam pixels stay strictly inside the local browser memory for MediaPipe inference and live canvas drawing. Neither workout logs nor ML dataset clips save images or video.

**Q62. If you send workout context and voice audio to Gemini Live, what data actually leaves the user's browser?**  
Only when the user explicitly initiates a live voice session do compressed `16 kHz` mic audio and compact JSON workout telemetry (`exerciseId`, `repCount`, active cues, and confirmed preferences) travel via our Node proxy to Gemini Live — never video pixels.

**Q63. Could FORMOS cause physical injury if someone relies blindly on an algorithmic depth threshold?**  
FORMOS presents general fitness guidance, respects non-medical disclaimers, never forces targets (all sets can be paused/ended at any moment via voice or button), and refuses to count forced/jerky reps below confidence or minimum duration bounds (`700ms` squats). It is explicitly **not** medical rehabilitation or physical therapy clearance.

**Q64. Does FORMOS claim HIPAA, GDPR certification, or clinical validation?**  
No. It is a hackathon wellness/fitness software prototype running local browser persistence (`localStorage`), with clear privacy notice framing on `/diagnostics/dataset` acknowledging that skeletal landmark series still qualify as sensitive behavioral/biometric data if exported.

**Q65. What stops Gemini from silently wiping all my workout history or trainer preferences?**  
Workout session deletion isn't even exposed as an agent tool, and `clear_trainer_memory`, `delete_trainer_preference`, `cancel_workout`, and `complete_workout` are all shielded behind single-use 30-second `ConfirmationGate` user approvals.

**Q66. How do you ensure API secrets never accidentally appear in the frontend bundle or logs?**  
API keys live exclusively in `.env` (gitignored), load strictly inside `server/env.ts`, are verified absent from `dist/` during build checks (`0` leaked patterns), and error handlers redact credential strings before returning HTTP/WebSocket error messages.

---

## Category 10 — Scalability, Business Model & Persistence (Q67–Q71)

**Q67. Isn't `localStorage` (`~5–10 MB` browser quota) a dead end for multi-year history or multi-device users?**  
For a zero-auth hackathon MVP, `localStorage` (`5` clean versioned keys) gives instant offline persistence and privacy. Architecturally, all persistence runs behind clean repository interfaces (`LocalStorageWorkoutAdapter`, `LocalStorageRecommendationAdapter`, `trainerMemoryStorage`), ready to swap in PostgreSQL/Supabase adapters without touching engines or UI.

**Q68. What are your actual server compute costs per concurrent video user?**  
Near zero for computer vision — every user's browser runs MediaPipe WASM/WebGL locally, so backend CPU handles only lightweight Node `/api/training-profile/analyze`, `/api/exercises`, and WebSocket proxying for optional voice coaching.

**Q69. How hard is it to add Exercise #11 (e.g., Bicep Curl or Burpee)?**  
Four modular steps: add metadata in `src/exercises/exerciseRegistry.ts`, write an isolated class implementing `ExerciseTrackingEngine` and register it in `ExerciseEngineRegistry`, add a procedural clip in `src/features/exercises/Exercise3DViewer.tsx`, and add unit tests covering state transitions and coaching candidates.

**Q70. What is a realistic commercialization path without overclaiming unproven traction?**  
Freemium consumer fitness web app (free deterministic CV + 10 exercises + 3D previews offline; paid tier for optional cloud sync, hosted voice minutes, and trainer-branded analytics) or white-label gym/corporate-wellness form education kiosks.

**Q71. Why did your production main bundle shrink from ~`654 kB` down to ~`509 kB`?**  
In Phase 5C.7, we isolated Three.js (`vendor-three` ~`930 kB` raw / `245 kB` gzip) and diagnostic routes into lazy-loaded dynamic chunks so users landing on Overview or Live Workout don't download Three.js until rendering a 3D viewer.

---

## Category 11 — Testing, Verification & Honest Readiness (Q72–Q75)

**Q72. When you say "234 Vitest tests pass", does that mean all 10 exercises passed live webcam workouts?**  
**No — and we never claim that.** Our `234` Vitest tests (`28` files) and `6` Python ML tests verify geometry math, finite-state transitions, hold accumulators, Zod tool schemas, `ConfirmationGate`, failover logic, storage compatibility, coaching rules, and API validation using deterministic fixtures and mocks. **Physical webcam acceptance (`0/10`), live mic/speaker E2E, and Chrome visual sign-off remain pending.**

**Q73. Why wasn't full physical Chrome DevTools / hardware testing completed before Phase 6?**  
Browser automation could not connect reliably to a physical hardware stream with calibrated human reps across all 10 camera angles inside the headless environment, and Gemini API key authorization failed live credential validation on the test keys configured locally. Rather than fabricating test logs, we documented exact blockers transparently in `HARDWARE_TEST_REPORT.md` and `RELEASE_READINESS.md`.

**Q74. If TypeScript, Vitest (`234`), Python (`6`), and Vite build (`2974` modules) all pass, what actually remains to go to public production?**  
Four concrete milestones: (1) complete guided physical human acceptance across all 10 exercises + live mic/speaker session (`HARDWARE_TEST_REPORT.md`), (2) record consented multi-participant clips in `/diagnostics/dataset` to unblock Random Forest training, (3) extend adaptive progression & `3+3` verification beyond squats, and (4) swap `localStorage` adapters for authenticated cloud storage.

**Q75. Why did the Overview UI show `"All configured Gemini API credentials failed authorization"` in the user screenshot?**  
That message proves our `GeminiKeyPool` error-classification and graceful degradation work honestly: when configured keys in `.env` lack valid authorization (or are revoked/invalid), Node rejects unsafe loops, surfaces a truthful status message in `GlobalConnectionStatus`, and keeps camera tracking and manual workout controls fully usable.

---

## Category 12 — Team Ownership & Engineering Integrity (Q76–Q78)

**Q76. How did your 4-member team divide ownership and verify what was built?**  
Ownership aligns naturally across our four architectural pillars: (1) **Product, UX & Unified Lifecycle** (`ProductShell`, 17 routes, `workoutLifecycle`), (2) **Computer Vision & 3D Biomechanics** (MediaPipe, `poseGeometry`, 10 `src/engines/*`, `Exercise3DViewer`), (3) **Agentic Voice & API Resilience** (`server/voiceSocket`, 25 Zod tools, `GeminiKeyPool`, `ExerciseDB`), and (4) **Coaching Intelligence, Verification & ML/QA** (`CoachingVerificationEngine`, Trainer Memory, 118-feature ML pipeline, 234 Vitest + 6 Python tests).

**Q77. Did you use AI coding assistance during development, and how did you ensure you deeply understand and own every line?**  
Yes — we leveraged AI engineering workflows incrementally across Phases 0–6 alongside strict TypeScript contracts (`4` tsconfig targets), explicit domain math (`poseGeometry`, population SD, hysteresis FSMs), and `240` combined automated tests (`234` Vitest + `6` Python). Every threshold, error code, and architectural trade-off in these defense documents maps straight to inspected source lines we can explain step by step.

**Q78. If you had one extra week after this hackathon, what single engineering upgrade would you prioritize first?**  
Running a structured multi-person recording & physical hardware validation sprint: executing all 10 exercises physically on camera to tune floor-exercise angles (plank/mountain climber), recording consented human clips into `/diagnostics/dataset` to unblock and evaluate the Random Forest model with real `LeaveOneGroupOut` F1 metrics, and migrating storage interfaces to authenticated backend persistence.
